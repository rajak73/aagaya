"use client";

import useSWR from "swr";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { keys } from "./api";
import type { ChannelStatusDTO, NotificationsPageDTO, UserDTO, WatchDTO } from "./contracts";

/** Current user. Seeded on first render from the server session (see <Providers>). */
export function useMe() {
  const { data, error, isLoading, mutate } = useSWR<{ user: UserDTO | null }>(keys.me, {
    revalidateOnFocus: true,
  });
  return { user: data?.user ?? null, error, isLoading, mutate };
}

export function useChannels() {
  return useSWR<ChannelStatusDTO>(keys.channels, { revalidateOnFocus: false });
}

/**
 * Live data polls every few seconds while the tab is visible, so an alert shows up (toast, bell,
 * card state) within seconds of a restock. SWR pauses polling in hidden tabs and revalidates on
 * focus, so background tabs cost nothing.
 */
export const LIVE_POLL_MS = 6_000;
const live = { refreshInterval: LIVE_POLL_MS, refreshWhenHidden: false, refreshWhenOffline: false, dedupingInterval: 2_000 };

export function useWatches(enabled = true) {
  return useSWR<{ watches: WatchDTO[] }>(enabled ? keys.watches : null, live);
}

export function useNotifications(enabled = true) {
  return useSWR<NotificationsPageDTO>(enabled ? keys.notifications : null, live);
}

const flagMemory = new Map<string, boolean>();
const flagListeners = new Set<() => void>();
function subscribeFlags(cb: () => void) {
  flagListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    flagListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
function readFlag(key: string): boolean {
  const remembered = flagMemory.get(key);
  if (remembered !== undefined) return remembered;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/**
 * A boolean remembered in localStorage (e.g. a dismissed banner). Storage can be missing or throw
 * (private mode, blocked site data), so every access is guarded and an in-memory value covers this
 * visit. Undefined during SSR/hydration, so callers can avoid a flash of the wrong state.
 */
export function useStoredFlag(key: string): [boolean | undefined, (v: boolean) => void] {
  const value = useSyncExternalStore(
    subscribeFlags,
    () => readFlag(key),
    () => undefined,
  );
  const set = useCallback(
    (v: boolean) => {
      flagMemory.set(key, v);
      try {
        if (v) window.localStorage.setItem(key, "1");
        else window.localStorage.removeItem(key);
      } catch {
        // storage unavailable: the in-memory value still applies for this visit
      }
      flagListeners.forEach((l) => l());
    },
    [key],
  );
  return [value, set];
}

const reducedQuery = "(prefers-reduced-motion: reduce)";
function subscribeReduced(cb: () => void) {
  const mq = window.matchMedia(reducedQuery);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

/** True when the user asked the OS for less motion. False during SSR. */
export function usePrefersReducedMotion() {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(reducedQuery).matches,
    () => false,
  );
}

/** Re-render every `ms` so relative times ("2 min ago") stay fresh. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Whole seconds left until `endsAt` (epoch ms), ticking down; 0 when unset or past. */
export function useCountdown(endsAt: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endsAt === null) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= endsAt) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, [endsAt]);
  return endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - now) / 1000));
}

const noopSubscribe = () => () => {};
/** False during SSR + hydration, true afterwards. Use to gate portals and browser-only UI. */
export function useIsClient() {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}
