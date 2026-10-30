import type { StoreAdapterId } from "./constants";

/**
 * Polling policy. The unit of work is a *product listing* (one store URL / one colour),
 * never a user or a size: one fetch returns every size, and every watcher of every size
 * on that listing shares it. Popular listings get polled faster, idle ones not at all.
 */

/** Per-store politeness limits, enforced by one BullMQ queue per adapter. */
export const STORE_RATE_LIMITS: Record<
  StoreAdapterId,
  { max: number; durationMs: number; concurrency: number }
> = {
  myntra: { max: 20, durationMs: 60_000, concurrency: 2 },
  ajio: { max: 20, durationMs: 60_000, concurrency: 2 },
  shopify: { max: 60, durationMs: 60_000, concurrency: 4 },
  demo: { max: 600, durationMs: 60_000, concurrency: 8 },
};

/** Claimed products are pushed this far into the future until their check job reschedules them. */
export const CHECK_LEASE_SEC = 120;
/** Upper bound for exponential backoff on failing listings. */
export const MAX_BACKOFF_SEC = 60 * 60;
/** Resolving a URL reuses the stored snapshot if it was fetched this recently. */
export const PRODUCT_FRESHNESS_SEC = 10 * 60;
/** After this many consecutive not_found results the listing stops being polled. */
export const NOT_FOUND_GIVE_UP_AFTER = 12;

/** Base polling interval for a listing, or null if nobody is watching it. */
export function baseIntervalSec(adapter: StoreAdapterId, watcherCount: number): number | null {
  if (watcherCount <= 0) return null;
  if (adapter === "demo") return 10;
  if (watcherCount >= 100) return 60;
  if (watcherCount >= 25) return 120;
  if (watcherCount >= 5) return 180;
  return 300;
}

export interface NextCheckInput {
  adapter: StoreAdapterId;
  watcherCount: number;
  consecutiveFailures: number;
}

/**
 * Seconds until the next check: base interval, doubled per consecutive failure
 * (capped at MAX_BACKOFF_SEC), with ±15% jitter so listings don't synchronise.
 */
export function nextCheckDelaySec(input: NextCheckInput, rand: () => number = Math.random): number | null {
  const base = baseIntervalSec(input.adapter, input.watcherCount);
  if (base === null) return null;
  const failures = Math.max(0, Math.min(input.consecutiveFailures, 12));
  const backedOff = Math.min(base * 2 ** failures, Math.max(base, MAX_BACKOFF_SEC));
  const jitter = 1 + (rand() * 2 - 1) * 0.15;
  return Math.max(5, Math.round(backedOff * jitter));
}
