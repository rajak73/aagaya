import type { StoreAdapterId } from "@aagaya/shared";
import type { WorkerConfig } from "./config";
import { SEND_CHANNELS, type SendChannel } from "./queues";

/**
 * Which channels alerts may use besides the in-app inbox (which every alert gets).
 * In development every channel is allowed; unconfigured ones go to the dev outbox.
 */
export interface ChannelPolicy {
  production: boolean;
  /** Channels with a real provider. */
  configured: Record<SendChannel, boolean>;
}

/** Anyone can toggle demo-store stock, so demo alerts must never cost money (WhatsApp, Telegram, email). */
const DEMO_CHANNELS: ReadonlySet<SendChannel> = new Set(["webpush"]);

/** `overrides`: providers injected in place of the configured ones (tests) count as configured. */
export function channelPolicy(config: WorkerConfig, overrides: Partial<Record<SendChannel, unknown>> = {}): ChannelPolicy {
  return {
    production: config.production,
    configured: Object.fromEntries(SEND_CHANNELS.map((c) => [c, Boolean(config[c] ?? overrides[c])])) as Record<SendChannel, boolean>,
  };
}

/**
 * Why an alert about a listing on `adapter` may not go out on `channel`, or null if it may.
 * Production only: a row for an unconfigured channel would never be delivered, and demo listings
 * only alert in-app and by web push.
 */
export function channelBlocked(policy: ChannelPolicy, channel: SendChannel, adapter: StoreAdapterId | null): string | null {
  if (!policy.production) return null;
  if (!policy.configured[channel]) return `${channel} is not configured`;
  if (adapter === "demo" && !DEMO_CHANNELS.has(channel)) return "demo store alerts only go in-app and by web push";
  return null;
}
