import type { AlertContext, AlertCopy } from "../messages";
import type { SendChannel } from "../queues";

export type FetchFn = typeof fetch;

export interface Recipient {
  userId: string;
  phone: string | null;
  email: string | null;
  telegramChatId: string | null;
  name: string | null;
}

/** Everything a provider needs to deliver one notification row. */
export interface OutgoingAlert {
  notificationId: number;
  channel: SendChannel;
  recipient: Recipient;
  copy: AlertCopy;
  /** Tracking redirect (/r/n/:id). */
  url: string | null;
  imageUrl: string | null;
  /** Structured data for templated channels (WhatsApp); null if the listing was deleted. */
  ctx: AlertContext | null;
  /** Web push tag: one notification per size instead of a stack. */
  tag: string | null;
}

export interface DeliveryResult {
  /** Stored in notifications.provider: "whatsapp-cloud" | "telegram" | "resend" | "webpush" | "dev". */
  provider: string;
  providerMessageId: string | null;
}

export interface ChannelProvider {
  readonly name: string;
  send(alert: OutgoingAlert): Promise<DeliveryResult>;
}

/**
 * A delivery failure, classified.
 * permanent      - will never succeed as-is (bad number, blocked bot, invalid template): fail now, no retries.
 * retryAfterMs   - provider asked us to slow down for that long, without using up an attempt.
 * throttleScope  - who is throttled: "provider" (default; the whole channel queue pauses) or just this
 *                  "recipient" (e.g. Telegram's per-chat limit; only this job waits).
 * recipientGone  - the recipient can no longer be reached on this channel (e.g. blocked the bot).
 * code           - "no_recipient": nothing to deliver to (the row is skipped, not failed).
 */
export class ProviderError extends Error {
  readonly permanent: boolean;
  readonly status?: number;
  readonly code?: string;
  readonly retryAfterMs?: number;
  readonly throttleScope: "provider" | "recipient";
  readonly recipientGone: boolean;

  constructor(
    message: string,
    opts: {
      permanent: boolean;
      status?: number;
      code?: string;
      retryAfterMs?: number;
      throttleScope?: "provider" | "recipient";
      recipientGone?: boolean;
      cause?: unknown;
    },
  ) {
    super(message, { cause: opts.cause });
    this.name = "ProviderError";
    this.permanent = opts.permanent;
    this.status = opts.status;
    this.code = opts.code;
    this.retryAfterMs = opts.retryAfterMs;
    this.throttleScope = opts.throttleScope ?? "provider";
    this.recipientGone = opts.recipientGone ?? false;
  }
}

/** 408/425/429/5xx are worth retrying; every other 4xx will fail the same way again. */
export const isTransientStatus = (status: number) => status === 408 || status === 425 || status === 429 || status >= 500;

/** Retry-After header (seconds or HTTP date) in ms, clamped to [1s, 10min]. */
export function parseRetryAfter(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const secs = Number(value);
  const ms = Number.isFinite(secs) ? secs * 1000 : Date.parse(value) - Date.now();
  if (!Number.isFinite(ms)) return undefined;
  return Math.min(Math.max(ms, 1000), 10 * 60_000);
}
