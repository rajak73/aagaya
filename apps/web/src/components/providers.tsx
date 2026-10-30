"use client";

import { MotionConfig } from "motion/react";
import { useEffect, useSyncExternalStore } from "react";
import { toast, Toaster } from "sonner";
import { SWRConfig } from "swr";
import { fetcher, isApiError, keys } from "@/lib/api";
import { AppConfigProvider } from "@/lib/app-config";
import type { UserDTO } from "@/lib/contracts";
import { takeFlashToast } from "@/lib/flash";

const wideQuery = "(min-width: 1024px)";
const subscribeWide = (cb: () => void) => {
  const mq = window.matchMedia(wideQuery);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

/** Shows a toast queued before a full page load (e.g. "Logged out" after the hard redirect). */
function FlashToast() {
  useEffect(() => {
    const msg = takeFlashToast();
    if (msg) toast(msg);
  }, []);
  return null;
}

export function Providers({
  initialUser,
  devTools,
  children,
}: {
  initialUser: UserDTO | null;
  devTools: boolean;
  children: React.ReactNode;
}) {
  // Phones: bottom-center, in thumb reach and next to card actions (Undo). Desktop: bottom-right,
  // out of the way of forms and content in the middle of the page.
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(wideQuery).matches, () => false);
  return (
    <AppConfigProvider value={{ devTools }}>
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
        <FlashToast />
        {/* Pages with a sticky bottom bar raise toasts via --toast-lift (globals.css). Two at a time. */}
        <Toaster
          position={wide ? "bottom-right" : "bottom-center"}
          visibleToasts={2}
          offset={{ bottom: "calc(20px + var(--toast-lift, 0px))" }}
          mobileOffset={{ bottom: "calc(12px + var(--toast-lift, 0px) + env(safe-area-inset-bottom, 0px))", left: 12, right: 12 }}
          toastOptions={{
            classNames: {
              toast:
                "!rounded-2xl !border-2 !border-ink !bg-ink !text-paper !shadow-[4px_4px_0_0_var(--color-volt)] !font-sans !gap-3 !py-3.5",
              title: "!font-semibold !text-[15px]",
              description: "!text-paper/75",
              actionButton: "!bg-volt !text-ink !font-semibold !rounded-lg !h-9 !px-3 !text-sm",
              cancelButton: "!bg-ink-3 !text-paper !rounded-lg",
              icon: "!text-volt",
            },
          }}
        />
      </SWRConfig>
    </AppConfigProvider>
  );
}
