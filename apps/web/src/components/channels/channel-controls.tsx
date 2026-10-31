"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, Send } from "lucide-react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { api, isApiError, keys } from "@/lib/api";
import type { UserDTO } from "@/lib/contracts";
import { useMe } from "@/lib/hooks";
import { disablePush, enablePush, getPushState, PushError, type PushState } from "@/lib/push";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** Push state of this browser, plus enable/disable actions that keep the session's count in sync. */
export function usePush() {
  const [state, setState] = useState<PushState | "loading">("loading");
  const [busy, setBusy] = useState(false);
  const { mutate } = useSWRConfig();

  useEffect(() => {
    let alive = true;
    getPushState()
      .then((s) => alive && setState(s))
      .catch(() => alive && setState("unsupported"));
    return () => {
      alive = false;
    };
  }, []);

  const enable = useCallback(async () => {
    setBusy(true);
    try {
      await enablePush();
      setState("on");
      toast("Browser alerts on 🔔", { description: "We'll ping this device the moment your size is back." });
      void mutate(keys.me);
      return true;
    } catch (err) {
      if (err instanceof PushError) {
        if (err.reason === "denied") setState("denied");
        // Nothing this browser can do about it (this session): stop offering the switch.
        if (err.reason === "unsupported" || err.reason === "private") setState("unsupported");
        const title =
          err.reason === "denied"
            ? "Notifications are blocked"
            : err.reason === "private"
              ? "Private window?"
              : err.reason === "service" || err.reason === "unsupported"
                ? "This browser can't do push"
                : "Couldn't turn on browser alerts";
        toast.error(title, { description: err.message, duration: 9000 });
      } else {
        toast.error("Couldn't turn on browser alerts", { description: "Check your connection and try again." });
      }
      return false;
    } finally {
      setBusy(false);
    }
  }, [mutate]);

  const disable = useCallback(async () => {
    setBusy(true);
    try {
      await disablePush();
      setState("off");
      toast("Browser alerts off for this device");
      void mutate(keys.me);
    } catch {
      toast.error("Couldn't turn off browser alerts. Try again?");
    } finally {
      setBusy(false);
    }
  }, [mutate]);

  return { state, busy, enable, disable };
}

export function pushStateCopy(state: PushState | "loading"): string {
  switch (state) {
    case "on":
      return "On for this browser.";
    case "off":
      return "Get a pop-up on this device, even with the tab closed.";
    case "denied":
      return "Blocked in your browser settings. Allow notifications for this site to turn it on.";
    case "needs-install":
      return "On iPhone: tap Share → Add to Home Screen, open AaGaya from there, then enable.";
    case "unsupported":
      return "This browser doesn't support push notifications.";
    default:
      return "Checking this browser…";
  }
}

export function PushSwitch({ push }: { push: ReturnType<typeof usePush> }) {
  const { state, busy, enable, disable } = push;
  return (
    <Switch
      label="Browser push alerts"
      checked={state === "on"}
      disabled={busy || state === "loading" || state === "unsupported" || state === "needs-install" || state === "denied"}
      onChange={(next) => void (next ? enable() : disable())}
    />
  );
}

/**
 * Whether a push nudge has anything to offer in this state: a button (off), confirmation (on) or
 * the iPhone install instruction. Hide nudge cards when this is false (blocked / unsupported / loading).
 */
export const pushNudgeVisible = (state: PushState | "loading") => state === "off" || state === "on" || state === "needs-install";

export function PushNudgeButton({
  className,
  variant = "outline",
  push,
}: {
  className?: string;
  variant?: "outline" | "volt" | "primary";
  /** Share the parent's push state (so it can hide itself on the same answer). */
  push?: ReturnType<typeof usePush>;
}) {
  const own = usePush();
  const { state, busy, enable } = push ?? own;
  // Nothing the user can do from here (blocked / no support): render nothing rather than a dead card.
  if (!pushNudgeVisible(state)) return null;
  if (state === "on") {
    return (
      <p className={className}>
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-mint-ink">
          <BellRing className="size-4" aria-hidden /> Browser alerts are on
        </span>
      </p>
    );
  }
  if (state === "needs-install") {
    // iPhone: nothing to click yet, but there's a fix — explain it.
    return <p className={cn("max-w-xs text-sm text-muted", className)}>{pushStateCopy(state)}</p>;
  }
  return (
    <Button
      variant={variant}
      size="md"
      className={className}
      loading={busy}
      onClick={() => void enable()}
    >
      <BellRing aria-hidden /> Enable browser alerts
    </Button>
  );
}

/** Opens the bot deep link, then polls /api/me until the bot confirms the link. */
export function useTelegramConnect() {
  const { user, mutate } = useMe();
  const [waitingRaw, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const wasLinked = useRef(user?.telegramLinked ?? false);
  const waiting = waitingRaw && !user?.telegramLinked;

  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    const t = setInterval(() => {
      if (Date.now() - started > 3 * 60_000) {
        setWaiting(false);
        return;
      }
      void mutate();
    }, 3000);
    return () => clearInterval(t);
  }, [waiting, mutate]);

  useEffect(() => {
    const linked = user?.telegramLinked ?? false;
    if (linked && !wasLinked.current) {
      toast("Telegram connected ✈️", { description: user?.telegramUsername ? `Alerts will reach @${user.telegramUsername}` : undefined });
    }
    wasLinked.current = linked;
  }, [user?.telegramLinked, user?.telegramUsername]);

  const connect = useCallback(async () => {
    // Open the tab synchronously so popup blockers allow it, then point it at the bot.
    const tab = window.open("", "_blank");
    setBusy(true);
    try {
      const { url } = await api.telegramLink();
      if (tab) tab.location.href = url;
      else window.location.href = url;
      setWaiting(true);
    } catch (err) {
      tab?.close();
      if (isApiError(err, "CHANNEL_NOT_CONFIGURED")) {
        toast.error("Telegram isn't set up on this server yet", { description: "WhatsApp, push and in-app alerts still work." });
      } else {
        toast.error("Couldn't start Telegram linking. Try again?");
      }
    } finally {
      setBusy(false);
    }
  }, []);

  const unlink = useCallback(async () => {
    setBusy(true);
    try {
      const { user: next } = await api.telegramUnlink();
      await mutate({ user: next }, { revalidate: false });
      toast("Telegram disconnected");
    } catch {
      toast.error("Couldn't disconnect Telegram. Try again?");
    } finally {
      setBusy(false);
    }
  }, [mutate]);

  return { user: user as UserDTO | null, waiting, busy, connect, unlink };
}

export function TelegramNudgeButton({ className }: { className?: string }) {
  const { user, waiting, busy, connect } = useTelegramConnect();
  if (user?.telegramLinked) {
    return (
      <p className={className}>
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-mint-ink">
          <Send className="size-4" aria-hidden /> Telegram connected{user.telegramUsername ? ` as @${user.telegramUsername}` : ""}
        </span>
      </p>
    );
  }
  return (
    <Button variant="outline" size="md" className={className} loading={busy} onClick={() => void connect()}>
      <Send aria-hidden /> {waiting ? "Waiting for Telegram…" : "Connect Telegram"}
    </Button>
  );
}
