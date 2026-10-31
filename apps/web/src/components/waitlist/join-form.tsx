"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { ArrowRight, Check, CircleCheck, KeyRound, Link2, Lock, UsersRound } from "lucide-react";
import { normalizeIndianPhone } from "@aagaya/shared";
import { OtpLogin } from "@/components/auth/otp-login";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { api, isApiError, keys } from "@/lib/api";
import { attributionBody, referralSnapshot, subscribeAttribution } from "@/lib/attribution";
import { celebrate } from "@/lib/confetti";
import type { WaitlistMeDTO } from "@/lib/contracts";
import { useChannels } from "@/lib/hooks";
import { LEGAL, mailto } from "@/lib/legal";
import { useOnLoggedIn } from "@/lib/session-client";
import { cn, extractUrl } from "@/lib/utils";
import { PRIVACY_LINE } from "@/lib/waitlist-copy";

function formatLocal(digits: string) {
  const d = digits.slice(0, 10);
  return d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d;
}

/** Inline phone problem, or null. `final` = on submit (also flags an empty field). */
function phoneProblem(local: string, final: boolean): string | null {
  if (!local) return final ? "Enter your WhatsApp number. That's where the launch ping goes." : null;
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
/** Error state: the halo switches to the error tint too (A13). */
const fieldError = "border-hot-ink focus-within:border-hot-ink focus-within:shadow-[0_0_0_4px_rgb(255_90_54/0.22)]";

export interface JoinFormProps {
  /** Prefill "What are you waiting for?" (e.g. a link /track couldn't follow in waitlist mode). */
  defaultUrl?: string;
  /** "full": phone + link + privacy; "compact": phone + button only (final CTA). */
  variant?: "full" | "compact";
  submitLabel?: string;
  className?: string;
  onJoined?: (entry: WaitlistMeDTO | null) => void;
  /** Tells the card when the form turns into "already on the list" (it hides the progress bar). */
  onAlreadyJoinedChange?: (already: boolean) => void;
}

/**
 * That number is on the list, but this device has no cookie. No dead end: log in to restore the
 * spot (verify sets the waitlist cookie), or open the private spot link they saved.
 */
function AlreadyOnList({ local, onReset, className }: { local: string; onReset: () => void; className?: string }) {
  const { data: channels } = useChannels();
  const canLogin = channels?.otp !== false;
  const [open, setOpen] = useState(false);
  const onLoggedIn = useOnLoggedIn();
  const { mutate } = useSWRConfig();

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cn("text-left", className)} role="status">
      <span className="grid size-11 place-items-center rounded-xl bg-mint-soft text-mint-ink" aria-hidden>
        <CircleCheck className="size-6" />
      </span>
      <h3 className="mt-4 text-xl leading-7 font-semibold tracking-[-0.015em]">You&apos;re already on the list</h3>
      <p className="mt-1.5 text-[15px] leading-[22px] text-muted">That number joined earlier, so the spot is safe. Bring it to this device:</p>

      <div className="mt-5 space-y-2.5">
        {canLogin ? (
          <Button variant="primary" size="lg" className="w-full" onClick={() => setOpen(true)}>
            Log in to restore your spot
          </Button>
        ) : null}
        <p className="flex items-start gap-2.5 rounded-xl bg-paper px-3.5 py-3 text-[13px] leading-[18px] text-muted">
          <KeyRound className="mt-px size-4 shrink-0 text-ink" aria-hidden />
          <span>
            <b className="font-semibold text-ink">Open the spot link you saved.</b> It brings your spot back on any device.
            {!canLogin ? (
              <>
                {" "}
                Lost it?{" "}
                <a href={mailto(LEGAL.contactEmail, "Restore my waitlist spot")} className="font-semibold text-ink underline decoration-ink/25 underline-offset-4">
                  Email us
                </a>{" "}
                from the number&apos;s owner and we&apos;ll help.
              </>
            ) : null}
          </span>
        </p>
      </div>

      <Button variant="ghost" size="sm" className="-ml-3.5 mt-3 text-muted hover:text-ink" onClick={onReset}>
        Use a different number
      </Button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Restore your spot" description="We'll WhatsApp a login code to the number you joined with.">
        <OtpLogin
          initialPhone={local}
          onSuccess={async (user) => {
            await onLoggedIn(user);
            const data = (await mutate(keys.waitlistMe)) as { entry: WaitlistMeDTO | null } | undefined;
            setOpen(false);
            if (data?.entry) toast(`Your spot is back: #${data.entry.position.toLocaleString("en-IN")} 🙌`);
            else toast("You're logged in, but we couldn't find a spot for that number.");
          }}
        />
      </Sheet>
    </motion.div>
  );
}

/**
 * Waitlist sign-up: WhatsApp number (+91, numeric keypad, inline validation), optional
 * "what are you waiting for" link, honeypot. On success the shared SWR entry updates, so every
 * waitlist panel on the page swaps to the status view.
 *
 * Before hydration the submit button is a disabled "getting ready" button and the form is POST:
 * with three text fields there's no implicit submit, so a number can never end up in a URL (B1).
 */
export function JoinForm({
  defaultUrl,
  variant = "full",
  submitLabel = "Join the waitlist",
  className,
  onJoined,
  onAlreadyJoinedChange,
}: JoinFormProps) {
  const id = useId();
  const { mutate } = useSWRConfig();
  const [local, setLocal] = useState("");
  const [url, setUrl] = useState(defaultUrl ?? "");
  const [website, setWebsite] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [alreadyJoined, setAlreadyJoinedState] = useState(false);
  const phoneRef = useRef<HTMLInputElement>(null);
  const referred = useSyncExternalStore(subscribeAttribution, referralSnapshot, () => null);
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);

  const setAlreadyJoined = (v: boolean) => {
    setAlreadyJoinedState(v);
    onAlreadyJoinedChange?.(v);
  };

  // Arriving on /#join (header CTA from another page): land on the number field.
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
        else toast("Welcome back. You're already in 👋");
      } else {
        // Someone's number (maybe theirs, from another device): reveal nothing, offer recovery.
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
      <AlreadyOnList
        local={local}
        className={className}
        onReset={() => {
          setAlreadyJoined(false);
          setLocal("");
          setTouched(false);
          requestAnimationFrame(() => phoneRef.current?.focus());
        }}
      />
    );
  }

  const compact = variant === "compact";
  const submitButton = (
    <Button
      type={hydrated ? "submit" : "button"}
      variant="volt"
      size="xl"
      loading={submitting || !hydrated}
      aria-label={hydrated ? undefined : `${submitLabel} (loading)`}
      className={compact ? "w-full sm:w-auto" : "mt-5 w-full"}
    >
      {submitLabel} <ArrowRight aria-hidden />
    </Button>
  );

  return (
    <form
      method="post"
      className={cn("text-left", className)}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {referred && !compact && hydrated ? (
        <p className="mb-4 flex items-start gap-2 rounded-xl bg-volt-soft px-3 py-2.5 text-[13px] leading-[18px] text-ink">
          <UsersRound className="mt-px size-4 shrink-0" aria-hidden />
          <span>
            <b className="font-semibold">A friend invited you.</b> Joining with their link moves them up the line.
          </span>
        </p>
      ) : null}

      <label htmlFor={`${id}-phone`} className={cn("block text-sm font-semibold", compact && "sr-only")}>
        Your WhatsApp number
      </label>
      <div className={cn(compact && "flex flex-col gap-3 sm:flex-row")}>
        <div
          className={cn(
            field,
            !compact && "mt-2",
            // Never flex-1 in the phone column: it collapsed the field to 27px (A4).
            "h-14 w-full shrink-0 sm:w-auto sm:flex-1",
            inline ? fieldError : "border-line-strong hover:border-ink/40",
          )}
        >
          <span className="flex h-full items-center gap-1.5 border-r border-line bg-paper px-3.5 text-[17px] font-semibold text-ink">
            <span aria-hidden className="text-base">
              🇮🇳
            </span>{" "}
            +91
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
        {compact ? submitButton : null}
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
              placeholder="Paste any product link"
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
            Optional. Tell us what you&apos;re waiting for. The stores people ask for most go live first.
          </p>
        </>
      ) : null}

      {/* Honeypot: hidden from people and assistive tech; bots fill it. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor={`${id}-website`}>Website</label>
        <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      {!compact ? submitButton : null}
      <p className="mt-3 flex items-center justify-center gap-1.5 text-[13px] text-muted">
        <Lock className="size-3.5" aria-hidden /> {PRIVACY_LINE}
      </p>
      <p className="mt-1 text-center text-[12px] leading-4 text-faint">
        By joining you agree to our{" "}
        <Link href="/privacy" className="font-medium text-muted underline decoration-ink/20 underline-offset-2 hover:text-ink">
          Privacy Policy
        </Link>
        .
      </p>
    </form>
  );
}
