"use client";

import { animate, motion, useInView } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Check, Copy, Share2, Users } from "lucide-react";
import { WAITLIST_REFERRAL_BONUS } from "@aagaya/shared";
import { Sticker } from "@/components/ui/bits";
import { AnchorButton, Button } from "@/components/ui/button";
import { useAppConfig } from "@/lib/app-config";
import type { WaitlistMeDTO } from "@/lib/contracts";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { FOUNDING_PERKS_LINE, REFERRAL_LINE, shareMessage, whatsappShareHref } from "@/lib/waitlist-copy";

const noop = () => () => {};

/** "#37", counting down from a few places back on first view: moving up the line, literally. */
function Position({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduced = usePrefersReducedMotion();
  const shown = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fmt = (n: number) => `#${Math.round(n).toLocaleString("en-IN")}`;
    if (reduced || !inView || shown.current) {
      el.textContent = fmt(value);
      return;
    }
    shown.current = true;
    const from = value + Math.min(40, Math.max(6, Math.round(value * 0.5)));
    const controls = animate(from, value, {
      duration: 1.1,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => (el.textContent = fmt(v)),
    });
    return () => controls.stop();
  }, [value, inView, reduced]);

  return (
    <span ref={ref} className="tabular-nums">
      #{value.toLocaleString("en-IN")}
    </span>
  );
}

function shortUrl(url: string) {
  return url.replace(/^https?:\/\/(www\.)?/, "");
}

/**
 * The "you're in" moment: position, founding status, referral link (copy / WhatsApp / native share).
 * Dark card: the one celebratory surface on the page.
 */
export function WaitlistStatus({ entry, className }: { entry: WaitlistMeDTO; className?: string }) {
  const { waitlistGoal } = useAppConfig();
  const [copied, setCopied] = useState(false);
  const canShare = useSyncExternalStore(noop, () => typeof navigator !== "undefined" && "share" in navigator, () => false);
  const toFounding = entry.position - waitlistGoal;
  // Real movement only (others' referrals can move you down too); older API builds lack basePosition.
  const moved = typeof entry.basePosition === "number" ? Math.max(0, entry.basePosition - entry.position) : 0;
  const spotsLeft = Math.max(0, waitlistGoal - entry.total);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(entry.referralUrl);
      setCopied(true);
      toast("Link copied. Paste it in the group chat 📲");
      setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error("Couldn't copy. Long-press the link to copy it instead.");
    }
  };

  const nativeShare = async () => {
    try {
      await navigator.share({ title: "AaGaya", text: shareMessage(entry.referralUrl).replace(entry.referralUrl, "").trim(), url: entry.referralUrl });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      void copy();
    }
  };

  return (
    <motion.section
      data-surface="dark"
      aria-labelledby="wl-status-title"
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 300, damping: 28 }}
      className={cn("relative overflow-hidden rounded-3xl bg-ink p-5 text-paper shadow-e3 sm:p-7", className)}
    >
      <div aria-hidden className="pointer-events-none absolute -top-32 -right-24 size-72 rounded-full bg-volt/10 blur-3xl" />

      <div className="relative flex items-start justify-between gap-3">
        <p className="eyebrow !text-paper/60">You&apos;re in</p>
        {entry.isFoundingMember ? (
          <Sticker rotate={4} className="-mt-0.5 shrink-0 border-volt shadow-none">
            Founding member
          </Sticker>
        ) : null}
      </div>

      <h2 id="wl-status-title" className="relative mt-3">
        <span className="sr-only">Your position: </span>
        <span className="display block text-[88px] leading-[0.85] text-volt sm:text-[112px]">
          <Position value={entry.position} />
        </span>
        <span className="mt-3 block text-xl leading-7 font-semibold tracking-[-0.015em]">
          {entry.isFoundingMember ? "You're a Founding Member." : "You're in line."}
        </span>
      </h2>
      <p className="relative mt-1.5 max-w-[34em] text-[15px] leading-[22px] text-paper/70">
        {entry.isFoundingMember
          ? `${FOUNDING_PERKS_LINE}. We'll WhatsApp you the day we launch.`
          : `${entry.position.toLocaleString("en-IN")} of ${entry.total.toLocaleString("en-IN")} on the list — ${toFounding.toLocaleString("en-IN")} ${toFounding === 1 ? "spot" : "spots"} from the Founding ${waitlistGoal}. Share your link to move up.`}
      </p>

      <div className="relative mt-6 border-t border-paper/10 pt-5">
        {entry.isFoundingMember ? (
          <>
            <p className="text-[15px] font-semibold">Bring your crew into the Founding {waitlistGoal}</p>
            <p className="mt-0.5 text-sm leading-5 text-paper/60">
              {spotsLeft > 0
                ? `${spotsLeft.toLocaleString("en-IN")} founding ${spotsLeft === 1 ? "spot" : "spots"} left. Send your link before they're gone.`
                : `The Founding ${waitlistGoal} is full. Friends who join now still get early access, in line order.`}
            </p>
          </>
        ) : (
          <>
            <p className="text-[15px] font-semibold">Move up the line</p>
            <p className="mt-0.5 text-sm leading-5 text-paper/60">{REFERRAL_LINE}</p>
          </>
        )}

        <div className="mt-4 flex h-12 items-center gap-2 rounded-xl border border-paper/15 bg-ink-2 pr-1.5 pl-3.5">
          <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-paper/85" title={entry.referralUrl}>
            {shortUrl(entry.referralUrl)}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void copy()}
            className="h-9 rounded-lg bg-paper/10 px-3 text-paper hover:bg-paper/20"
            aria-label={copied ? "Copied" : "Copy your referral link"}
          >
            {copied ? <Check className="text-volt" aria-hidden /> : <Copy aria-hidden />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>

        <div className="mt-3 flex gap-2">
          <AnchorButton
            href={whatsappShareHref(entry.referralUrl)}
            target="_blank"
            rel="noopener"
            variant="whatsapp"
            size="xl"
            className="flex-1"
          >
            <WhatsAppGlyph /> Share on WhatsApp
          </AnchorButton>
          {canShare ? (
            <Button
              variant="dark-outline"
              size="icon"
              className="size-14 rounded-2xl"
              onClick={() => void nativeShare()}
              aria-label="More ways to share"
            >
              <Share2 aria-hidden />
            </Button>
          ) : null}
        </div>

        <p className="mt-4 flex items-center gap-2 text-[13px] text-paper/60">
          <Users className="size-4 shrink-0" aria-hidden />
          {entry.referralCount > 0 ? (
            <span>
              <b className="font-semibold text-paper">
                {entry.referralCount} {entry.referralCount === 1 ? "friend" : "friends"} joined
              </b>
              {moved > 0 ? ` · you moved up ${moved} ${moved === 1 ? "spot" : "spots"}` : null}
            </span>
          ) : entry.isFoundingMember ? (
            <span>No friends in yet. One message to the group chat does it.</span>
          ) : (
            <span>Your first friend moves you up {WAITLIST_REFERRAL_BONUS} spots.</span>
          )}
        </p>
      </div>
    </motion.section>
  );
}

export function WhatsAppGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={cn("size-5", className)} aria-hidden>
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3c-.2.3-.9.9-.9 2.2s1 2.6 1.1 2.7c.1.2 1.9 2.9 4.6 4.1 1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.2-.3-.3-.5-.4z" />
    </svg>
  );
}
