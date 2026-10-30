"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { api, keys } from "./api";
import type { UserDTO } from "./contracts";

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

export function useLogout() {
  const { mutate } = useSWRConfig();
  const router = useRouter();
  return useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Even if the call fails, drop local state; the cookie is httpOnly so the server decides.
    }
    // Clear every cached per-user response.
    await mutate((key) => typeof key === "string" && key !== keys.me && key !== keys.channels, undefined, {
      revalidate: false,
    });
    await mutate(keys.me, { user: null }, { revalidate: false });
    toast("Logged out. Phir milenge 👋");
    router.push("/");
    router.refresh();
  }, [mutate, router]);
}
