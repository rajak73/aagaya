import webpush from "web-push";
import { and, eq, gte, inArray, pushSubscriptions, sql, type Database } from "@aagaya/db";
import type { WebPushConfig } from "../config";
import { renderWebPush } from "../messages";
import { ProviderError, isTransientStatus, type ChannelProvider, type DeliveryResult, type OutgoingAlert } from "./types";

export type PushSender = (
  subscription: webpush.PushSubscription,
  payload: string,
  options: webpush.RequestOptions,
) => Promise<unknown>;

const statusOf = (err: unknown): number | undefined =>
  typeof (err as { statusCode?: unknown })?.statusCode === "number" ? (err as { statusCode: number }).statusCode : undefined;

/** Browsers pushed to at once per notification. */
export const PUSH_CONCURRENCY = 5;
/** A subscription the push service rejected this many times in a row is deleted. */
export const MAX_PUSH_REJECTIONS = 5;

/** Like Promise.all(items.map(fn)), with at most `limit` calls in flight. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return out;
}

/**
 * One notification row per user, delivered to every browser they subscribed. Delivered if at
 * least one browser accepted it, so a retry never re-pushes to browsers that already got it.
 * Expired subscriptions (404/410) are deleted at once. Other rejections bump failure_count, and
 * MAX_PUSH_REJECTIONS in a row delete the subscription. Network errors, 429 and 5xx don't count:
 * they say nothing about the subscription (an outage on our side would otherwise wipe them all).
 */
export class WebPushProvider implements ChannelProvider {
  readonly name = "webpush";

  constructor(
    private readonly db: Database,
    private readonly cfg: WebPushConfig,
    private readonly appUrl: string,
    private readonly sender: PushSender = webpush.sendNotification,
  ) {}

  async send(alert: OutgoingAlert): Promise<DeliveryResult> {
    const subs = await this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, alert.recipient.userId));
    if (!subs.length) throw new ProviderError("no push subscriptions", { permanent: true, code: "no_recipient" });

    const payload = JSON.stringify(
      renderWebPush(alert.copy, { url: alert.url, imageUrl: alert.imageUrl, appUrl: this.appUrl, tag: alert.tag }),
    );
    const options: webpush.RequestOptions = {
      vapidDetails: { subject: this.cfg.subject, publicKey: this.cfg.publicKey, privateKey: this.cfg.privateKey },
      TTL: 6 * 3600, // a restock alert is worthless after a few hours
      urgency: "high",
      timeout: 10_000,
    };
    const results = await mapLimit(subs, PUSH_CONCURRENCY, async (sub) => {
      try {
        await this.sender({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, options);
        return { id: sub.id, ok: true as const };
      } catch (err) {
        return { id: sub.id, ok: false as const, err, status: statusOf(err) };
      }
    });

    const delivered = results.filter((r) => r.ok).map((r) => r.id);
    const failures = results.filter((r) => !r.ok);
    const gone = failures.filter((r) => r.status === 404 || r.status === 410);
    const failed = failures.filter((r) => !gone.includes(r));
    const rejected = failed.filter((r) => r.status !== undefined && !isTransientStatus(r.status));

    if (delivered.length) {
      await this.db
        .update(pushSubscriptions)
        .set({ failureCount: 0, lastSuccessAt: new Date() })
        .where(inArray(pushSubscriptions.id, delivered));
    }
    if (gone.length) await this.db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone.map((r) => r.id)));
    if (rejected.length) {
      const ids = rejected.map((r) => r.id);
      await this.db
        .update(pushSubscriptions)
        .set({ failureCount: sql`${pushSubscriptions.failureCount} + 1` })
        .where(inArray(pushSubscriptions.id, ids));
      await this.db
        .delete(pushSubscriptions)
        .where(and(inArray(pushSubscriptions.id, ids), gte(pushSubscriptions.failureCount, MAX_PUSH_REJECTIONS)));
    }

    if (delivered.length) return { provider: this.name, providerMessageId: `${delivered.length}/${subs.length} browsers` };
    if (!failed.length) {
      throw new ProviderError("all push subscriptions have expired", { permanent: true, status: 410, recipientGone: true });
    }
    const first = failed[0]!;
    // Network errors have no status and are worth retrying.
    const transient = failed.some((r) => r.status === undefined || isTransientStatus(r.status));
    throw new ProviderError(`webpush ${first.status ?? "network"}: ${(first.err as Error)?.message ?? "failed"}`, {
      permanent: !transient,
      status: first.status,
      cause: first.err,
    });
  }
}
