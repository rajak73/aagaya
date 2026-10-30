"use client";

import useSWR from "swr";
import { useEffect, useState, useSyncExternalStore } from "react";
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

export function useWatches(enabled = true) {
  return useSWR<{ watches: WatchDTO[] }>(enabled ? keys.watches : null, { refreshInterval: 30_000 });
}

export function useNotifications(enabled = true) {
  return useSWR<NotificationsPageDTO>(enabled ? keys.notifications : null, { refreshInterval: 30_000 });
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
