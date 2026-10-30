"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useSWRConfig } from "swr";
import { api, keys } from "./api";
import type { UserDTO } from "./contracts";
import { flashToast } from "./flash";

/** After OTP login: seed the SWR session and re-render server components (header, gated pages). */
export function useOnLoggedIn() {
  const { mutate } = useSWRConfig();
  const router = useRouter();
  return useCallback(
    async (user: UserDTO) => {
      await mutate(keys.me, { user }, { revalidate: false });
      router.refresh();
    },
    [mutate, router],
  );
}

/**
 * Log out and leave with a full page load: a soft router.push + refresh could race the
 * session-gated page's own re-render and leave you on /dashboard. A hard navigation also drops
 * every per-user cache in memory.
 */
export function useLogout() {
  const { mutate } = useSWRConfig();
  return useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Even if the call fails, drop local state; the cookie is httpOnly so the server decides.
    }
    await mutate(() => true, undefined, { revalidate: false });
    flashToast("Logged out. Phir milenge 👋");
    // Deliberately a full page load (see above), not router.push.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  }, [mutate]);
}
