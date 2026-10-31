"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, isApiError } from "@/lib/api";
import type { UserDTO } from "@/lib/contracts";
import { useOnLoggedIn } from "@/lib/session-client";

/**
 * "Continue as guest": a demo-store-only session with no OTP (pre-launch production has no WhatsApp
 * to deliver codes). Alerts land in the in-app inbox and as browser push.
 */
export function GuestButton({
  onDone,
  variant = "volt",
  size = "lg",
  className,
  children = "Continue as guest",
}: {
  onDone: (user: UserDTO) => void | Promise<void>;
  variant?: "volt" | "outline" | "primary";
  size?: "md" | "lg" | "xl";
  className?: string;
  children?: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const onLoggedIn = useOnLoggedIn();
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { user } = await api.guest();
          await onLoggedIn(user);
          await onDone(user);
        } catch (err) {
          toast.error(
            isApiError(err, "RATE_LIMITED")
              ? "Lots of people are trying the demo right now. Try again in a minute."
              : isApiError(err, "NETWORK")
                ? "You seem to be offline. Check your connection."
                : "Couldn't start a guest session. Try again?",
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
    </Button>
  );
}

/** "or" divider between the two ways in. */
export function OrDivider({ className }: { className?: string }) {
  return (
    <div className={className} role="separator" aria-orientation="horizontal">
      <div className="flex items-center gap-3 text-[12px] font-medium tracking-[0.08em] text-faint uppercase">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}
