"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { ArrowRight, Check, CircleCheck, Gift, Link2, Lock } from "lucide-react";
import { normalizeIndianPhone } from "@aagaya/shared";
import { Button } from "@/components/ui/button";
import { api, isApiError, keys } from "@/lib/api";
import { attributionBody, referralSnapshot, subscribeAttribution } from "@/lib/attribution";
import { celebrate } from "@/lib/confetti";
import type { WaitlistMeDTO } from "@/lib/contracts";
import { cn, extractUrl } from "@/lib/utils";

import { PRIVACY_LINE } from "@/lib/waitlist-copy";

function formatLocal(digits: string) {
  const d = digits.slice(0, 10);
  return d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d;
}

/** Inline phone problem, or null. `final` = on submit (also flags an empty field). */
function phoneProblem(local: string, final: boolean): string | null {
  if (!local) return final ? "Enter your WhatsApp number — that's where the launch ping goes." : null;
  if (local.length < 10) return final ? `That's ${local.length} digits. Indian mobile numbers have 10.` : null;
  if (!normalizeIndianPhone(local)) return "Indian mobile numbers start with 6, 7, 8 or 9.";
  return null;
}

function joinErrorCopy(err: unknown): string {
  if (isApiError(err, "BAD_REQUEST")) return err.message || "That number doesn't look right. Use a 10-digit Indian mobile number.";
  if (isApiError(err, "RATE_LIMITED")) return "Too many sign-ups from your network. Give it a few minutes and try again.";
  if (isApiError(err, "NETWORK")) return "You seem to be offline. Check your connection and try again.";
  return "Something broke on our side. Try again in a moment.";
}

const noopSubscribe = () => () => {};

/** Field shell shared by the phone and link inputs (system: 1px line-strong, ink + volt halo on focus). */
const field =
  "flex items-center overflow-hidden rounded-xl border bg-card transition-[border-color,box-shadow] duration-150 focus-within:border-ink focus-within:shadow-[0_0_0_4px_rgb(198_255_61/0.55)]";

export interface JoinFormProps {
  /** Prefill "What are you waiting for?" (e.g. a link /track couldn't follow in waitlist mode). */
  defaultUrl?: string;
  /** "full": phone + link + privacy; "compact": phone + button only (final CTA). */
  variant?: "full" | "compact";
  submitLabel?: string;
  className?: string;
  onJoined?: (entry: WaitlistMeDTO | null) => void;
}

/**
 * Waitlist sign-up: WhatsApp number (+91, numeric keypad, inline validation), optional
 * "what are you waiting for" link, honeypot. On success the shared SWR entry updates, so every
 * waitlist panel on the page swaps to the status view.
 */
export function JoinForm({ defaultUrl, variant = "full", submitLabel = "Join the waitlist", className, onJoined }: JoinFormProps) {
  const id = useId();
  const { mutate } = useSWRConfig();
  const [local, setLocal] = useState("");
  const [url, setUrl] = useState(defaultUrl ?? "");
  const [website, setWebsite] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [alreadyJoined, setAlreadyJoined] = useState(false);
  const phoneRef = useRef<HTMLInputElement>(null);
  const referred = useSyncExternalStore(subscribeAttribution, referralSnapshot, () => null);
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);

  // Header / final CTA link to #join: land on the number field.
  useEffect(() => {
    if (variant !== "full") return;
    const focusIfJoin = () => {
      if (window.location.hash === "#join") phoneRef.current?.focus({ preventScroll: true });
    };
    focusIfJoin();
    window.addEventListener("hashchange", focusIfJoin);
    return () => window.removeEventListener("hashchange", focusIfJoin);
  }, [variant]);

  const inline = error ?? (touched ? phoneProblem(local, false) : null);
  const valid = normalizeIndianPhone(local) !== null;

  const submit = async () => {
    const problem = phoneProblem(local, true);
    if (problem) {
      setError(problem);
      phoneRef.current?.focus();
      return;
    }
    const phone = normalizeIndianPhone(local)!;
    const wanted = url.trim() ? extractUrl(url).slice(0, 2000) : undefined;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.joinWaitlist({
        phone,
        ...(wanted ? { wantedUrl: wanted } : {}),
        ...(website ? { website } : {}),
        ...attributionBody(),
      });
      void mutate(keys.waitlistStats);
      if (res.entry) {
        await mutate(keys.waitlistMe, { entry: res.entry }, { revalidate: false });
        if (res.status === "joined") void celebrate();
        else toast("Welcome back — you're already in 👋");
      } else {
        // Someone's number (maybe theirs, from another device): reveal nothing, reassure.
        setAlreadyJoined(true);
      }
      onJoined?.(res.entry);
    } catch (err) {
      setError(joinErrorCopy(err));
      if (isApiError(err, "BAD_REQUEST")) phoneRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  };

  if (alreadyJoined) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className={cn("text-left", className)}
        role="status"
      >
        <span className="grid size-11 place-items-center rounded-xl bg-mint-soft text-mint-ink" aria-hidden>
          <CircleCheck className="size-6" />
        </span>
        <h3 className="mt-4 text-xl leading-7 font-semibold tracking-[-0.015em]">You&apos;re already on the list</h3>
        <p className="mt-1.5 text-[15px] leading-[22px] text-muted">
          That number joined earlier, so your spot is safe. Check your position on the device you joined from — it&apos;s saved there.
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-3.5 mt-3 text-muted hover:text-ink"
          onClick={() => {
            setAlreadyJoined(false);
            setLocal("");
            setTouched(false);
            requestAnimationFrame(() => phoneRef.current?.focus());
          }}
        >
          Use a different number
        </Button>
      </motion.div>
    );
  }

  const compact = variant === "compact";

  return (
    <form
      className={cn("text-left", className)}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {referred && !compact && isClient ? (
        <p className="mb-4 flex items-start gap-2 rounded-xl bg-volt-soft px-3 py-2.5 text-[13px] leading-[18px] text-ink">
          <Gift className="mt-px size-4 shrink-0" aria-hidden />
          <span>
            <b className="font-semibold">A friend saved you a spot.</b> Joining moves them up the line too.
          </span>
        </p>
      ) : null}

      <label htmlFor={`${id}-phone`} className={cn("block text-sm font-semibold", compact && "sr-only")}>
        Your WhatsApp number
      </label>
      <div className={cn(compact ? "flex flex-col gap-3 sm:flex-row" : "")}>
        <div
          className={cn(
            field,
            !compact && "mt-2",
            "h-14 flex-1",
            inline ? "border-hot-ink focus-within:border-hot-ink" : "border-line-strong hover:border-ink/40",
          )}
        >
          <span className="flex h-full items-center gap-1.5 border-r border-line bg-paper px-3.5 text-[17px] font-semibold text-ink">
            <span aria-hidden className="text-base">🇮🇳</span> +91
          </span>
          <input
            ref={phoneRef}
            id={`${id}-phone`}
            name="phone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            enterKeyHint={compact ? "go" : "next"}
            placeholder="98765 43210"
            value={formatLocal(local)}
            onChange={(e) => {
              let d = e.target.value.replace(/\D/g, "");
              if (d.length > 10 && d.startsWith("91")) d = d.slice(2);
              if (d.length > 10 && d.startsWith("0")) d = d.slice(1);
              setLocal(d.slice(0, 10));
              setError(null);
            }}
            onBlur={() => local && setTouched(true)}
            aria-invalid={inline ? true : undefined}
            aria-describedby={`${id}-phone-help`}
            className="h-full min-w-0 flex-1 bg-transparent px-3.5 text-[17px] font-semibold tracking-wide tabular-nums placeholder:font-medium placeholder:text-faint outline-none focus:outline-none"
          />
          <AnimatePresence>
            {valid && !inline ? (
              <motion.span
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.4, opacity: 0 }}
                className="mr-3.5 grid size-6 shrink-0 place-items-center rounded-full bg-mint text-white"
                aria-hidden
              >
                <Check className="size-3.5" strokeWidth={3} />
              </motion.span>
            ) : null}
          </AnimatePresence>
        </div>
        {compact ? (
          <Button type="submit" variant="volt" size="xl" loading={submitting} className="sm:w-auto">
            {submitLabel} <ArrowRight aria-hidden />
          </Button>
        ) : null}
      </div>
      <p
        id={`${id}-phone-help`}
        role={inline ? "alert" : undefined}
        className={cn("text-[13px] leading-[18px]", inline ? "mt-2 font-medium text-hot-ink" : "sr-only")}
      >
        {inline ?? "We'll WhatsApp you once, the day we launch."}
      </p>

      {!compact ? (
        <>
          <label htmlFor={`${id}-url`} className="mt-5 flex items-baseline justify-between text-sm font-semibold">
            What are you waiting for?
            <span className="text-[13px] font-normal text-faint">Optional</span>
          </label>
          <div className={cn(field, "mt-2 h-12 border-line-strong pl-3.5 hover:border-ink/40")}>
            <Link2 className="size-[18px] shrink-0 text-faint" aria-hidden />
            <input
              id={`${id}-url`}
              name="wantedUrl"
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              placeholder="Paste a Myntra, AJIO or any store link"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onPaste={(e) => {
                const text = e.clipboardData.getData("text");
                if (text && /https?:\/\//i.test(text)) {
                  e.preventDefault();
                  setUrl(extractUrl(text));
                }
              }}
              aria-describedby={`${id}-url-help`}
              className="h-full min-w-0 flex-1 truncate bg-transparent px-2.5 text-[15px] text-ink placeholder:text-faint outline-none focus:outline-none"
            />
          </div>
          <p id={`${id}-url-help`} className="sr-only">
            Optional. Any store works; we&apos;ll track it for you at launch.
          </p>
        </>
      ) : null}

      {/* Honeypot: hidden from people and assistive tech; bots fill it. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor={`${id}-website`}>Website</label>
        <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      {!compact ? (
        <>
          <Button type="submit" variant="volt" size="xl" loading={submitting} className="mt-5 w-full">
            {submitLabel} <ArrowRight aria-hidden />
          </Button>
          <p className="mt-3 flex items-center justify-center gap-1.5 text-[13px] text-muted">
            <Lock className="size-3.5" aria-hidden /> {PRIVACY_LINE}
          </p>
        </>
      ) : (
        <p className="mt-3 flex items-center justify-center gap-1.5 text-[13px] text-muted">
          <Lock className="size-3.5" aria-hidden /> {PRIVACY_LINE}
        </p>
      )}
    </form>
  );
}
