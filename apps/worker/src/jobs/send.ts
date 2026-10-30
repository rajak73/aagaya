import {
  and,
  eq,
  notifications,
  products,
  sql,
  stockEvents,
  stores,
  users,
  variants,
  watches,
  type Database,
} from "@aagaya/db";
import type { Logger, NotificationStatus } from "@aagaya/shared";
import { ProviderError, type ChannelProvider, type OutgoingAlert } from "../providers/types";
import type { SendChannel } from "../queues";
import type { Stats } from "../stats";
import { pushTag, toAlertContext } from "./context";

export interface SendDeps {
  db: Database;
  providers: Record<SendChannel, ChannelProvider>;
  log: Logger;
  stats?: Stats;
}

export interface SendInput {
  notificationId: number;
  /** 1-based number of this attempt. */
  attempt: number;
  maxAttempts: number;
}

export type SendOutcome =
  | { status: "sent" | "failed" | "skipped" | "noop" }
  /** Transient failure: the caller throws so BullMQ retries (or pauses the queue for retryAfterMs). */
  | { status: "retry"; error: Error; retryAfterMs?: number };

/**
 * Deliver one notification row through its channel's provider.
 * - permanent errors: status "failed" right away, no retries burned
 * - transient errors: error recorded, outcome "retry"; on the final attempt the row is "failed"
 * - recipient opted out / unlinked since fan-out: "skipped"
 * Rows that are no longer pending are left alone, so a duplicate job is a no-op.
 */
export async function runSend(deps: SendDeps, input: SendInput): Promise<SendOutcome> {
  const { db, log } = deps;
  const id = input.notificationId;

  const [claim] = await db
    .update(notifications)
    .set({ attempts: sql`${notifications.attempts} + 1` })
    .where(and(eq(notifications.id, id), eq(notifications.status, "pending")))
    .returning({ channel: notifications.channel });
  if (!claim) return { status: "noop" };
  if (claim.channel === "inapp") {
    await finish(db, id, "sent", { provider: "inapp" });
    return { status: "sent" };
  }
  const channel: SendChannel = claim.channel;

  const alert = await loadAlert(db, id, channel);
  if (!alert) return { status: "noop" };

  const unreachable = reachability(channel, alert.user);
  if (unreachable) {
    await finish(db, id, "skipped", { error: unreachable });
    log.info(`send #${id} ${channel} skipped: ${unreachable}`);
    return { status: "skipped" };
  }

  const provider = deps.providers[channel];
  try {
    const res = await provider.send(alert.outgoing);
    await finish(db, id, "sent", { provider: res.provider, providerMessageId: res.providerMessageId });
    deps.stats?.inc("sent");
    log.debug(`send #${id} ${channel} via ${res.provider}`, { providerMessageId: res.providerMessageId });
    return { status: "sent" };
  } catch (raw) {
    const err =
      raw instanceof ProviderError
        ? raw
        : new ProviderError((raw as Error)?.message ?? String(raw), { permanent: false, cause: raw });

    if (err.code === "no_recipient") {
      await finish(db, id, "skipped", { provider: provider.name, error: err.message });
      return { status: "skipped" };
    }
    if (err.recipientGone) await forgetRecipient(db, channel, alert.outgoing);

    const throttled = err.retryAfterMs !== undefined && !err.permanent;
    const final = err.permanent || (!throttled && input.attempt >= input.maxAttempts);
    if (final) {
      await finish(db, id, "failed", { provider: provider.name, error: err.message });
      deps.stats?.inc("sendFailed");
      log.warn(`send #${id} ${channel} failed${err.permanent ? " permanently" : " after final attempt"}: ${err.message}`);
      return err.permanent ? { status: "failed" } : { status: "retry", error: err };
    }
    await db
      .update(notifications)
      .set({ provider: provider.name, error: err.message.slice(0, 500) })
      .where(eq(notifications.id, id));
    log.warn(`send #${id} ${channel} attempt ${input.attempt}/${input.maxAttempts} failed, will retry: ${err.message}`);
    return { status: "retry", error: err, retryAfterMs: throttled ? err.retryAfterMs : undefined };
  }
}

async function finish(
  db: Database,
  id: number,
  status: Exclude<NotificationStatus, "pending">,
  extra: { provider?: string; providerMessageId?: string | null; error?: string },
): Promise<void> {
  await db
    .update(notifications)
    .set({
      status,
      provider: extra.provider,
      providerMessageId: extra.providerMessageId ?? null,
      error: extra.error ? extra.error.slice(0, 500) : null,
      sentAt: status === "sent" ? new Date() : null,
    })
    .where(eq(notifications.id, id));
}

interface LoadedAlert {
  outgoing: OutgoingAlert;
  user: { phone: string | null; whatsappOptIn: boolean; email: string | null; emailOptIn: boolean; telegramChatId: string | null };
}

async function loadAlert(db: Database, id: number, channel: SendChannel): Promise<LoadedAlert | null> {
  const [r] = await db
    .select({
      title: notifications.title,
      body: notifications.body,
      url: notifications.url,
      imageUrl: notifications.imageUrl,
      variantId: notifications.variantId,
      userId: users.id,
      phone: users.phone,
      whatsappOptIn: users.whatsappOptIn,
      email: users.email,
      emailOptIn: users.emailOptIn,
      telegramChatId: users.telegramChatId,
      name: users.name,
      eventType: stockEvents.type,
      oldPricePaise: stockEvents.oldPricePaise,
      newPricePaise: stockEvents.newPricePaise,
      productTitle: products.title,
      brand: products.brand,
      colorLabel: products.colorLabel,
      productPricePaise: products.pricePaise,
      productMrpPaise: products.mrpPaise,
      storeName: stores.name,
      sizeLabel: variants.sizeLabel,
      variantPricePaise: variants.pricePaise,
      variantMrpPaise: variants.mrpPaise,
      maxPricePaise: watches.maxPricePaise,
    })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.userId))
    .leftJoin(stockEvents, eq(stockEvents.id, notifications.eventId))
    .leftJoin(products, eq(products.id, notifications.productId))
    .leftJoin(stores, eq(stores.id, products.storeId))
    .leftJoin(variants, eq(variants.id, notifications.variantId))
    .leftJoin(watches, eq(watches.id, notifications.watchId))
    .where(eq(notifications.id, id));
  if (!r) return null;

  return {
    user: r,
    outgoing: {
      notificationId: id,
      channel,
      recipient: { userId: r.userId, phone: r.phone, email: r.email, telegramChatId: r.telegramChatId, name: r.name },
      copy: { title: r.title, body: r.body },
      url: r.url,
      imageUrl: r.imageUrl,
      ctx: toAlertContext(r, r.maxPricePaise ?? null),
      tag: pushTag(r.variantId),
    },
  };
}

/** Why the user can no longer be reached on this channel (changed settings after fan-out), or null. */
function reachability(channel: SendChannel, u: LoadedAlert["user"]): string | null {
  switch (channel) {
    case "whatsapp":
      return !u.phone ? "no phone number" : !u.whatsappOptIn ? "opted out of WhatsApp" : null;
    case "telegram":
      return u.telegramChatId ? null : "Telegram not linked";
    case "email":
      return !u.email ? "no email" : !u.emailOptIn ? "opted out of email" : null;
    case "webpush":
      return null; // the provider checks subscriptions
  }
}

/** The user blocked the bot / deleted their account: unlink so we stop trying. */
async function forgetRecipient(db: Database, channel: SendChannel, alert: OutgoingAlert): Promise<void> {
  if (channel === "telegram" && alert.recipient.telegramChatId) {
    await db
      .update(users)
      .set({ telegramChatId: null, telegramUsername: null })
      .where(and(eq(users.id, alert.recipient.userId), eq(users.telegramChatId, alert.recipient.telegramChatId)));
  }
}
