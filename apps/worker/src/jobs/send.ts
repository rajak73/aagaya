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
import type { Logger, NotificationStatus, StoreAdapterId } from "@aagaya/shared";
import { channelBlocked, type ChannelPolicy } from "../channels";
import type { AlertContext } from "../messages";
import { ProviderError, type ChannelProvider, type OutgoingAlert } from "../providers/types";
import type { SendChannel } from "../queues";
import type { Stats } from "../stats";
import { isEligible, pushTag, toAlertContext } from "./context";
import { MAX_EVENT_AGE_MS } from "./fanout";

export interface SendDeps {
  db: Database;
  providers: Record<SendChannel, ChannelProvider>;
  channels: ChannelPolicy;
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
  /**
   * Transient failure: the caller throws so BullMQ retries. With retryAfterMs the provider throttled
   * us: "queue" pauses the channel's whole queue, "job" only delays this one (one recipient is throttled).
   */
  | { status: "retry"; error: Error; retryAfterMs?: number; scope?: "queue" | "job" };

/**
 * Throttled retries don't use up the job's attempts, so this caps how often one row can be tried
 * (the attempts column counts every try) before it is failed instead of left pending.
 */
export const MAX_DELIVERY_TRIES = 25;

/**
 * Deliver one notification row through its channel's provider.
 * - permanent errors: status "failed" right away, no retries burned
 * - transient errors: error recorded, outcome "retry"; on the final attempt the row is "failed"
 * - recipient opted out / unlinked since fan-out, or the channel isn't allowed: "skipped"
 * - the alert stopped being true (size sold out again, price back above the target, event too old): "skipped"
 * Rows that are no longer pending are left alone, so a duplicate job is a no-op.
 */
export async function runSend(deps: SendDeps, input: SendInput): Promise<SendOutcome> {
  const { db, log } = deps;
  const id = input.notificationId;

  const [claim] = await db
    .update(notifications)
    .set({ attempts: sql`${notifications.attempts} + 1` })
    .where(and(eq(notifications.id, id), eq(notifications.status, "pending")))
    .returning({ channel: notifications.channel, tries: notifications.attempts });
  if (!claim) return { status: "noop" };
  if (claim.channel === "inapp") {
    await finish(db, id, "sent", { provider: "inapp" });
    return { status: "sent" };
  }
  const channel: SendChannel = claim.channel;

  const alert = await loadAlert(db, id, channel);
  if (!alert) return { status: "noop" };

  const skip = alert.stale ?? channelBlocked(deps.channels, channel, alert.storeAdapter) ?? reachability(channel, alert.user);
  if (skip) {
    await finish(db, id, "skipped", { error: skip });
    log.info(`send #${id} ${channel} skipped: ${skip}`);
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
    const final = err.permanent || (throttled ? claim.tries >= MAX_DELIVERY_TRIES : input.attempt >= input.maxAttempts);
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
    if (!throttled) return { status: "retry", error: err };
    return { status: "retry", error: err, retryAfterMs: err.retryAfterMs, scope: err.throttleScope === "recipient" ? "job" : "queue" };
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
  stale: string | null;
  storeAdapter: StoreAdapterId | null;
  user: {
    phone: string | null;
    whatsappOptIn: boolean;
    email: string | null;
    emailOptIn: boolean;
    emailVerifiedAt: Date | null;
    telegramChatId: string | null;
  };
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
      emailVerifiedAt: users.emailVerifiedAt,
      telegramChatId: users.telegramChatId,
      name: users.name,
      eventType: stockEvents.type,
      eventAt: stockEvents.createdAt,
      oldPricePaise: stockEvents.oldPricePaise,
      newPricePaise: stockEvents.newPricePaise,
      productTitle: products.title,
      brand: products.brand,
      colorLabel: products.colorLabel,
      productPricePaise: products.pricePaise,
      productMrpPaise: products.mrpPaise,
      storeName: stores.name,
      storeAdapter: stores.adapter,
      sizeLabel: variants.sizeLabel,
      variantColorLabel: variants.colorLabel,
      variantOptionValues: variants.optionValues,
      variantPricePaise: variants.pricePaise,
      variantMrpPaise: variants.mrpPaise,
      variantInStock: variants.inStock,
      variantActive: variants.isActive,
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

  const ctx = toAlertContext(r, r.maxPricePaise ?? null);
  return {
    user: r,
    storeAdapter: r.storeAdapter,
    stale: staleness(r, ctx),
    outgoing: {
      notificationId: id,
      channel,
      recipient: { userId: r.userId, phone: r.phone, email: r.email, telegramChatId: r.telegramChatId, name: r.name },
      copy: { title: r.title, body: r.body },
      url: r.url,
      imageUrl: r.imageUrl,
      ctx,
      tag: pushTag(r.variantId),
    },
  };
}

/**
 * Why a stock alert no longer holds, or null. Sends can run long after the fan-out (retries,
 * throttling, the recovery sweep after an outage), so its checks are repeated right before sending.
 */
function staleness(
  r: { eventAt: Date | null; variantId: number | null; variantInStock: boolean | null; variantActive: boolean | null },
  ctx: AlertContext | null,
): string | null {
  if (r.eventAt && Date.now() - r.eventAt.getTime() > MAX_EVENT_AGE_MS) return "alert is too old";
  if (r.variantId !== null && !(r.variantInStock && r.variantActive)) return "size is out of stock again";
  if (ctx && !isEligible(ctx.kind, ctx.pricePaise, ctx.targetPricePaise)) return "price is above the target again";
  return null;
}

/** Why the user can no longer be reached on this channel (changed settings after fan-out), or null. */
function reachability(channel: SendChannel, u: LoadedAlert["user"]): string | null {
  switch (channel) {
    case "whatsapp":
      return !u.phone ? "no phone number" : !u.whatsappOptIn ? "opted out of WhatsApp" : null;
    case "telegram":
      return u.telegramChatId ? null : "Telegram not linked";
    case "email":
      return !u.email ? "no email" : !u.emailVerifiedAt ? "email not confirmed" : !u.emailOptIn ? "opted out of email" : null;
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
