"use client";

import useSWR from "swr";
import { keys } from "./api";
import type { WaitlistMeDTO, WaitlistStatsDTO } from "./contracts";

/**
 * Public "Founding 100" counter. `initial` is the server-rendered value (no flash on first paint);
 * it refreshes on focus and every minute so a page left open stays roughly honest.
 */
export function useWaitlistStats(initial?: WaitlistStatsDTO | null) {
  return useSWR<WaitlistStatsDTO>(keys.waitlistStats, {
    fallbackData: initial ?? undefined,
    refreshInterval: 60_000,
    revalidateOnFocus: true,
  });
}

/**
 * The visitor's own waitlist entry (from the httpOnly waitlist cookie). `initial`: the server's
 * answer for this request, so a returning visitor sees their spot on first paint. Undefined means
 * "not known yet" (render the join form; swap in place if an entry turns up).
 */
export function useWaitlistMe(initial?: WaitlistMeDTO | null) {
  const { data, error, isLoading, mutate } = useSWR<{ entry: WaitlistMeDTO | null }>(keys.waitlistMe, {
    fallbackData: initial === undefined ? undefined : { entry: initial },
    revalidateOnFocus: true,
    // 401/404 won't change by retrying; the global onErrorRetry already skips 4xx.
  });
  return { entry: data?.entry ?? null, known: data !== undefined || Boolean(error), error, isLoading, mutate };
}

/** "Founding 100" phase: drives copy so low counts never look empty. */
export type FoundingPhase = "early" | "filling" | "full";

export function foundingPhase(stats: Pick<WaitlistStatsDTO, "total" | "goal">): FoundingPhase {
  if (stats.total >= stats.goal) return "full";
  if (stats.total < 10) return "early";
  return "filling";
}

export const ordinalPosition = (n: number) => `#${n.toLocaleString("en-IN")}`;
