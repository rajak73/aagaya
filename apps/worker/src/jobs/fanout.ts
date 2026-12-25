import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  notifications,
  or,
  products,
  pushSubscriptions,
  sql,
  stockEvents,
  stores,
  users,
  variants,
  watches,
  type Database,
  type Tx,
} from "@aagaya/db";
import { ALERT_COOLDOWN_MIN, type Logger, type NotificationChannel } from "@aagaya/shared";
import { signedNotificationPath } from "@aagaya/shared/signing";
import { channelBlocked, type ChannelPolicy } from "../channels";
import { absoluteUrl, alertCopy } from "../messages";
import { isSendChannel, type SendChannel, type SendItem } from "../queues";
import type { Stats } from "../stats";
import { currentPrice, isAlertKind, isEligible, toAlertContext } from "./context";

/** Alerts for events older than this are dropped: the size has most likely sold out again. */
export const MAX_EVENT_AGE_MS = 24 * 3600_000;

export interface FanoutDeps {
  db: Database;
  appUrl: string;
  linkSecret: string;
  channels: ChannelPolicy;
  enqueueSends: (items: SendItem[]) => Promise<void>;
  log: Logger;
  stats?: Stats;
  batchSize?: number;
}

export interface FanoutResult {
  status: "done" | "skipped";
  reason?: string;
  /** Watches flipped to "notified" by this run. */
  notified: number;
  /** Active watches left alone because of their price cap. */
  priceSkipped: number;
  /** Notification rows created by this run (all channels). */
  notifications: number;
}

interface WatchRow {
  watchId: number;
  userId: string;
  maxPricePaise: number | null;
  phone: string | null;
  whatsappOptIn: boolean;
  email: string | null;
  emailOptIn: boolean;
  emailVerifiedAt: Date | null;
  telegramChatId: string | null;
  hasPush: boolean;
}

/**
 * Channels a user asked for alerts on, besides the in-app inbox. Email needs a confirmed address,
 * so nobody can point alerts at someone else's inbox. Whether the channel may be used at all is
 * up to the ChannelPolicy.
 */
export function deliveryChannels(u: Omit<WatchRow, "watchId" | "userId" | "maxPricePaise">): SendChannel[] {
  const out: SendChannel[] = [];
  if (u.phone && u.whatsappOptIn) out.push("whatsapp");
  if (u.telegramChatId) out.push("telegram");
  if (u.email && u.emailOptIn && u.emailVerifiedAt) out.push("email");
  if (u.hasPush) out.push("webpush");
  return out;
}

/**
 * Fan one restock / price_drop event out to the active watches of its size, except those alerted
 * in the last ALERT_COOLDOWN_MIN minutes (a size flapping in and out of stock pings once).
 *
 * Watches are walked in id order (keyset, `batchSize` per transaction) and row-locked, so two
 * events for the same size can't both alert one watch. Each batch locks the listing row before its
 * watches: the lock order applySnapshot and the web app's watch writes use too, so they serialise
 * instead of deadlocking (the notification inserts need a key-share lock on the listing anyway).
 * Per watch the in-app row is inserted
 * first with ON CONFLICT DO NOTHING: it is the claim on (event, user). Only users whose claim
 * was inserted get their other channels and have their watch flipped to "notified", so a
 * retried job (even one that died between batches) never double-notifies, and a user who
 * re-armed in between isn't marked notified without an alert.
 */
export async function runFanout(deps: FanoutDeps, eventId: number): Promise<FanoutResult> {
  const { db, log } = deps;
  const result: FanoutResult = { status: "done", notified: 0, priceSkipped: 0, notifications: 0 };
  const skip = (reason: string): FanoutResult => {
    log.info(`fanout skipped for event #${eventId}: ${reason}`);
    return { ...result, status: "skipped", reason };
  };

  const [ev] = await db
    .select({
      eventType: stockEvents.type,
      productId: stockEvents.productId,
      variantId: stockEvents.variantId,
      oldPricePaise: stockEvents.oldPricePaise,
      newPricePaise: stockEvents.newPricePaise,
      createdAt: stockEvents.createdAt,
      productTitle: products.title,
      brand: products.brand,
      colorLabel: products.colorLabel,
      imageUrl: products.imageUrl,
      productPricePaise: products.pricePaise,
      productMrpPaise: products.mrpPaise,
      storeName: stores.name,
      storeAdapter: stores.adapter,
      sizeLabel: variants.sizeLabel,
      variantColorLabel: variants.colorLabel,
      variantOptionValues: variants.optionValues,
      variantInStock: variants.inStock,
      variantActive: variants.isActive,
      variantPricePaise: variants.pricePaise,
      variantMrpPaise: variants.mrpPaise,
    })
    .from(stockEvents)
    .innerJoin(products, eq(products.id, stockEvents.productId))
    .innerJoin(stores, eq(stores.id, products.storeId))
    .leftJoin(variants, eq(variants.id, stockEvents.variantId))
    .where(eq(stockEvents.id, eventId));

  if (!ev) return skip("event not found");
  const kind = ev.eventType;
  if (!isAlertKind(kind)) return skip(`${ev.eventType} events don't alert`);
  if (ev.variantId == null || ev.sizeLabel == null) return skip("size no longer exists");
  if (Date.now() - ev.createdAt.getTime() > MAX_EVENT_AGE_MS) return skip("event is too old");
  // The job may run late (backlog, retries): never announce a size that has sold out again.
  if (!ev.variantInStock || !ev.variantActive) return skip("size is out of stock again");

  const variantId = ev.variantId;
  const price = currentPrice(ev);
  const imageUrl = absoluteUrl(ev.imageUrl, deps.appUrl);

  // An earlier attempt may have committed notifications and died before enqueueing their sends.
  const orphaned = await db
    .select({ id: notifications.id, channel: notifications.channel })
    .from(notifications)
    .where(and(eq(notifications.eventId, eventId), eq(notifications.status, "pending"), ne(notifications.channel, "inapp")));
  const resend = orphaned.flatMap((n) => (isSendChannel(n.channel) ? [{ id: n.id, channel: n.channel }] : []));
  if (resend.length) await deps.enqueueSends(resend);

  let cursor = 0;
  for (;;) {
    const batch = await db.transaction(async (tx) => {
      const [listing] = await tx.select({ id: products.id }).from(products).where(eq(products.id, ev.productId)).for("update");
      if (!listing) return null;
      const rows = await lockActiveWatches(tx, variantId, cursor, deps.batchSize ?? 500);
      if (!rows.length) return null;

      const eligible = rows.filter((w) => isEligible(kind, price, w.maxPricePaise));
      const toSend = eligible.length ? await notifyWatches(tx, eligible) : [];
      return { lastId: rows[rows.length - 1]!.watchId, toSend, priceSkipped: rows.length - eligible.length };
    });
    if (!batch) break;
    cursor = batch.lastId;
    result.priceSkipped += batch.priceSkipped;
    if (batch.toSend.length) await deps.enqueueSends(batch.toSend);
  }

  deps.stats?.inc("notifications", result.notifications);
  log.info(
    `fanout #${eventId} ${kind} ${ev.sizeLabel} of "${ev.productTitle}": ${result.notified} watchers alerted, ` +
      `${result.notifications} notifications, ${result.priceSkipped} skipped by price cap`,
  );
  return result;

  async function notifyWatches(tx: Tx, eligible: WatchRow[]): Promise<SendItem[]> {
    const now = new Date();
    const plan = eligible.map((w) => {
      const copy = alertCopy(toAlertContext(ev!, w.maxPricePaise)!);
      const channels = deliveryChannels(w).filter((c) => !channelBlocked(deps.channels, c, ev!.storeAdapter));
      return { w, copy, channels };
    });
    const ids = await allocateIds(tx, plan.reduce((n, p) => n + 1 + p.channels.length, 0));
    const row = (p: (typeof plan)[number], channel: NotificationChannel) => {
      const id = ids.pop()!;
      return {
        id,
        userId: p.w.userId,
        watchId: p.w.watchId,
        eventId,
        productId: ev!.productId,
        variantId,
        channel,
        title: p.copy.title,
        body: p.copy.body,
        url: `${deps.appUrl}${signedNotificationPath(id, deps.linkSecret)}`,
        imageUrl,
      };
    };

    const claimed = await tx
      .insert(notifications)
      .values(plan.map((p) => ({ ...row(p, "inapp"), status: "sent" as const, provider: "inapp", sentAt: now })))
      .onConflictDoNothing({ target: [notifications.eventId, notifications.userId, notifications.channel] })
      .returning({ userId: notifications.userId });
    const claimedUsers = new Set(claimed.map((c) => c.userId));
    const fresh = plan.filter((p) => claimedUsers.has(p.w.userId));
    if (!fresh.length) return [];

    const others = fresh.flatMap((p) => p.channels.map((c) => row(p, c)));
    const inserted = others.length
      ? await tx
          .insert(notifications)
          .values(others)
          .onConflictDoNothing({ target: [notifications.eventId, notifications.userId, notifications.channel] })
          .returning({ id: notifications.id, channel: notifications.channel })
      : [];

    // Active and notified both count towards watcher_count, so the flip leaves it as it is.
    await tx
      .update(watches)
      .set({ status: "notified", notifyCount: sql`${watches.notifyCount} + 1`, notifiedAt: now, updatedAt: now })
      .where(and(inArray(watches.id, fresh.map((p) => p.w.watchId)), eq(watches.status, "active")));

    result.notified += fresh.length;
    result.notifications += claimed.length + inserted.length;
    return inserted.flatMap((n) => (isSendChannel(n.channel) ? [{ id: n.id, channel: n.channel }] : []));
  }
}

async function lockActiveWatches(tx: Tx, variantId: number, afterId: number, limit: number): Promise<WatchRow[]> {
  return tx
    .select({
      watchId: watches.id,
      userId: watches.userId,
      maxPricePaise: watches.maxPricePaise,
      phone: users.phone,
      whatsappOptIn: users.whatsappOptIn,
      email: users.email,
      emailOptIn: users.emailOptIn,
      emailVerifiedAt: users.emailVerifiedAt,
      telegramChatId: users.telegramChatId,
      hasPush: sql<boolean>`exists (select 1 from ${pushSubscriptions} where ${pushSubscriptions.userId} = ${watches.userId})`,
    })
    .from(watches)
    .innerJoin(users, eq(users.id, watches.userId))
    .where(
      and(
        eq(watches.variantId, variantId),
        eq(watches.status, "active"),
        gt(watches.id, afterId),
        or(isNull(watches.notifiedAt), lt(watches.notifiedAt, sql`now() - make_interval(mins => ${ALERT_COOLDOWN_MIN})`)),
      ),
    )
    .orderBy(asc(watches.id))
    .limit(limit)
    .for("update", { of: watches });
}

/** Reserve notification ids up front so each row's tracking URL can be written in the same insert. */
async function allocateIds(tx: Tx, n: number): Promise<number[]> {
  const rows = await tx.execute<{ id: string }>(
    sql`select nextval(pg_get_serial_sequence('notifications', 'id')) as id from generate_series(1, ${n}::int)`,
  );
  return rows.map((r) => Number(r.id)).reverse();
}
