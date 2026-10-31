"use client";

import { useEffect, useState } from "react";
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

/**
 * Scroll to the in-page join card (#join) and focus its number field. Returns false when the page
 * has no join card (the caller then navigates to /#join, where the form focuses itself).
 */
export function focusJoinForm(): boolean {
  const card = document.getElementById("join");
  if (!card) return false;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  card.querySelector<HTMLInputElement>('input[type="tel"]')?.focus({ preventScroll: true });
  return true;
}

/**
 * True while this page's join card (#join) is on screen, so the header's join CTA can step aside
 * instead of competing with it. Keyed by pathname: a stale answer from the last page never leaks.
 */
export function useJoinCardVisible(pathname: string | null) {
  const [state, setState] = useState<{ path: string | null; visible: boolean }>({ path: null, visible: false });
  useEffect(() => {
    let io: IntersectionObserver | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const attach = () => {
      const el = document.getElementById("join");
      if (!el) {
        // The card may mount a moment later (client panels); give up after a few seconds.
        if (tries++ < 16) timer = setTimeout(attach, 250);
        return;
      }
      io = new IntersectionObserver(([e]) => setState({ path: pathname, visible: e.isIntersecting }), {
        rootMargin: "-64px 0px 0px 0px",
        threshold: 0.1,
      });
      io.observe(el);
    };
    attach();
    return () => {
      io?.disconnect();
      clearTimeout(timer);
    };
  }, [pathname]);
  return state.path === pathname && state.visible;
}
