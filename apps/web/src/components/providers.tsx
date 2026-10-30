"use client";

import { MotionConfig } from "motion/react";
import { Toaster } from "sonner";
import { SWRConfig } from "swr";
import { fetcher, isApiError, keys } from "@/lib/api";
import type { UserDTO } from "@/lib/contracts";

export function Providers({ initialUser, children }: { initialUser: UserDTO | null; children: React.ReactNode }) {
  return (
    <SWRConfig
      value={{
        fetcher,
        fallback: { [keys.me]: { user: initialUser } },
        // 4xx answers won't change by retrying; network blips and 5xx will.
        onErrorRetry: (err, _key, _config, revalidate, { retryCount }) => {
          if (isApiError(err) && err.status >= 400 && err.status < 500) return;
          if (retryCount >= 4) return;
          setTimeout(() => revalidate({ retryCount }), 1500 * 2 ** retryCount);
        },
      }}
    >
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
      <Toaster
        position="top-center"
        offset={16}
        mobileOffset={12}
        toastOptions={{
          classNames: {
            toast:
              "!rounded-2xl !border-2 !border-ink !bg-ink !text-paper !shadow-[4px_4px_0_0_var(--color-volt)] !font-sans !gap-3 !py-3.5",
            title: "!font-semibold !text-[15px]",
            description: "!text-paper/75",
            actionButton: "!bg-volt !text-ink !font-semibold !rounded-lg",
            cancelButton: "!bg-ink-3 !text-paper !rounded-lg",
            icon: "!text-volt",
          },
        }}
      />
    </SWRConfig>
  );
}
