"use client";

import { useRef, useState } from "react";
import { ArrowLeft, MessageCircle, ShieldCheck, Wand2 } from "lucide-react";
import { maskPhone, normalizeIndianPhone } from "@aagaya/shared";
import { api, isApiError } from "@/lib/api";
import type { UserDTO } from "@/lib/contracts";
import { useCountdown } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const LEN = 6;

/** Epoch ms `sec` seconds from now (kept outside the component: only ever called from handlers). */
const secondsFromNow = (sec: number) => Date.now() + sec * 1000;

function formatLocal(digits: string) {
  const d = digits.slice(0, 10);
  return d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d;
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

function otpErrorCopy(err: unknown): string {
  if (isApiError(err, "OTP_INVALID")) return "Galat code. Check WhatsApp and try again.";
  if (isApiError(err, "OTP_EXPIRED")) return "That code is used up — it expired or had too many wrong tries. Get a new one below.";
  if (isApiError(err, "RATE_LIMITED")) {
    const wait = isApiError(err) ? err.retryAfterSec : null;
    if (wait && wait > 3600) return "Too many codes for this number today. Try again tomorrow, or use another number.";
    return "Too many attempts. Thoda ruk jao — you can try again when the timer runs out.";
  }
  if (isApiError(err, "NETWORK")) return "You seem to be offline. Check your connection.";
  if (isApiError(err, "BAD_REQUEST")) return "That number doesn't look right. Use a 10-digit Indian mobile number.";
  return "Something went wrong on our side. Please try again.";
}

/**
 * Phone → WhatsApp OTP login. Used inline (bottom sheet in the track flow) and on /login.
 * Paste / SMS autofill of the whole code works in any box; the form auto-submits on the 6th digit.
 */
export function OtpLogin({
  onSuccess,
  submitLabel = "Send code on WhatsApp",
  initialPhone,
}: {
  onSuccess: (user: UserDTO) => void | Promise<void>;
  /** Prefill the number (10 local digits), e.g. restoring a waitlist spot. */
  initialPhone?: string;
  submitLabel?: string;
}) {
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [local, setLocal] = useState(initialPhone?.replace(/\D/g, "").slice(-10) ?? "");
  const [e164, setE164] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState<number | null>(null);
  /** The current code is burned (expired / too many tries): only a new one can help. */
  const [expired, setExpired] = useState(false);
  const [shake, setShake] = useState(0);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const left = useCountdown(resendAt);

  const phoneValid = normalizeIndianPhone(local) !== null;

  const requestCode = async () => {
    const normalized = normalizeIndianPhone(local);
    if (!normalized) {
      setError("Enter a valid 10-digit Indian mobile number (starts with 6–9).");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await api.requestOtp(normalized);
      setE164(normalized);
      setDevCode(res.devCode ?? null);
      setResendAt(secondsFromNow(res.resendInSec));
      setCode("");
      setExpired(false);
      setStep("code");
      requestAnimationFrame(() => boxes.current[0]?.focus());
    } catch (err) {
      setError(otpErrorCopy(err));
      // Honest countdown: the server says exactly when another code may be requested.
      if (isApiError(err, "RATE_LIMITED") && err.retryAfterSec && err.retryAfterSec <= 3600) {
        setResendAt(secondsFromNow(err.retryAfterSec));
      }
    } finally {
      setSending(false);
    }
  };

  const verify = async (full: string) => {
    if (!e164 || full.length !== LEN || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      const { user } = await api.verifyOtp(e164, full);
      await onSuccess(user);
    } catch (err) {
      setError(otpErrorCopy(err));
      setShake((s) => s + 1);
      setCode("");
      if (isApiError(err, "OTP_EXPIRED")) {
        // Dead code: lock the boxes and hide it, so nobody keeps typing (or tapping) it.
        setExpired(true);
        setDevCode(null);
      } else {
        requestAnimationFrame(() => boxes.current[0]?.focus());
      }
    } finally {
      setVerifying(false);
    }
  };

  const fillFrom = (index: number, digits: string) => {
    const next = (code.slice(0, index) + digits).slice(0, LEN);
    setCode(next);
    setError(null);
    const focusAt = Math.min(next.length, LEN - 1);
    boxes.current[focusAt]?.focus();
    if (next.length === LEN) void verify(next);
  };

  return (
    <div>
      {step === "phone" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void requestCode();
          }}
          noValidate
        >
          <label htmlFor="otp-phone" className="text-sm font-medium">
            Your WhatsApp number
          </label>
          <div
            className={cn(
              "mt-2 flex h-14 items-center overflow-hidden rounded-xl border border-line-strong bg-card transition-[border-color,box-shadow] hover:border-ink/40 focus-within:border-ink focus-within:shadow-[0_0_0_4px_rgb(198_255_61/0.5)] focus-within:hover:border-ink",
              error &&
                "border-hot-ink hover:border-hot-ink focus-within:border-hot-ink focus-within:shadow-[0_0_0_4px_rgb(255_90_54/0.22)] focus-within:hover:border-hot-ink",
            )}
          >
            <span className="flex h-full items-center gap-1.5 border-r border-line bg-paper-2/60 px-3.5 text-[17px] font-semibold tabular-nums">
              <span aria-hidden>🇮🇳</span> +91
            </span>
            <input
              id="otp-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="98765 43210"
              value={formatLocal(local)}
              onChange={(e) => {
                let d = e.target.value.replace(/\D/g, "");
                if (d.length > 10 && d.startsWith("91")) d = d.slice(2);
                if (d.length > 10 && d.startsWith("0")) d = d.slice(1);
                setLocal(d.slice(0, 10));
                setError(null);
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby="otp-phone-help"
              className="h-full min-w-0 flex-1 bg-transparent px-3.5 text-[17px] font-semibold tracking-wide tabular-nums placeholder:font-normal placeholder:text-faint outline-none focus:outline-none"
              data-autofocus
            />
          </div>
          <p id="otp-phone-help" className={cn("mt-2 text-[13px] leading-[18px]", error ? "font-medium text-hot-ink" : "text-muted")} role={error ? "alert" : undefined}>
            {error ?? "We'll send a 6‑digit code on WhatsApp. No password, no spam."}
          </p>
          <Button type="submit" variant="volt" size="lg" className="mt-5 w-full" loading={sending} disabled={!phoneValid && local.length >= 10}>
            <MessageCircle aria-hidden />
            {submitLabel}
          </Button>
          <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-faint">
            <ShieldCheck className="size-3.5" aria-hidden /> Your number is only used for login and alerts.
          </p>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verify(code);
          }}
          noValidate
        >
          <p className="text-[15px] text-ink/80">
            Enter the code we sent to <b className="whitespace-nowrap text-ink">{e164 ? maskPhone(e164) : ""}</b> on WhatsApp.{" "}
            <button
              type="button"
              className="inline-flex items-center gap-1 font-semibold underline decoration-ink/30 underline-offset-4 hover:decoration-ink"
              onClick={() => {
                setStep("phone");
                setError(null);
                setCode("");
                setExpired(false);
              }}
            >
              <ArrowLeft className="size-3.5" aria-hidden /> Change
            </button>
          </p>

          <fieldset className={cn("mt-5 transition-opacity", expired && "opacity-45")} disabled={verifying || expired}>
            <legend className="sr-only">6-digit code</legend>
            <div key={shake} className={cn("grid grid-cols-6 gap-1.5 sm:gap-2", shake > 0 && "animate-shake")}>
              {Array.from({ length: LEN }, (_, i) => {
                const ch = code[i] ?? "";
                const active = i === Math.min(code.length, LEN - 1);
                return (
                  <input
                    key={i}
                    ref={(el) => {
                      boxes.current[i] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete={i === 0 ? "one-time-code" : "off"}
                    maxLength={i === 0 ? LEN : 1}
                    aria-label={`Digit ${i + 1}`}
                    value={ch}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "");
                      if (!digits) {
                        setCode(code.slice(0, i));
                        return;
                      }
                      fillFrom(i, digits.length > 1 ? digits : digits.slice(-1));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Backspace" && !ch && i > 0) {
                        e.preventDefault();
                        setCode(code.slice(0, i - 1));
                        boxes.current[i - 1]?.focus();
                      } else if (e.key === "ArrowLeft" && i > 0) {
                        boxes.current[i - 1]?.focus();
                      } else if (e.key === "ArrowRight" && i < LEN - 1) {
                        boxes.current[i + 1]?.focus();
                      }
                    }}
                    onPaste={(e) => {
                      const digits = e.clipboardData.getData("text").replace(/\D/g, "");
                      if (!digits) return;
                      e.preventDefault();
                      fillFrom(0, digits);
                    }}
                    className={cn(
                      "h-14 w-full min-w-0 rounded-xl border bg-card text-center font-mono text-2xl font-medium text-ink caret-ink transition-[border-color,box-shadow,background-color] sm:h-16 sm:text-[28px]",
                      "focus:border-ink focus:shadow-[0_0_0_4px_rgb(198_255_61/0.5)] outline-none focus:outline-none",
                      ch ? "border-ink/70" : active ? "border-ink/40" : "border-line-strong",
                      error && !expired && "border-hot-ink focus:border-hot-ink focus:shadow-[0_0_0_4px_rgb(255_90_54/0.22)]",
                      expired && "border-dashed border-ink/25 bg-paper",
                    )}
                  />
                );
              })}
            </div>
          </fieldset>

          <p className={cn("mt-3 min-h-5 text-[13px]", error ? "font-medium text-hot-ink" : "text-muted")} role={error ? "alert" : "status"}>
            {error ?? (verifying ? "Checking…" : "")}
          </p>

          {devCode ? (
            <button
              type="button"
              onClick={() => fillFrom(0, devCode)}
              className="mt-1 flex w-full items-center gap-2.5 rounded-xl border border-dashed border-ink/25 bg-paper-2/50 px-3 py-2.5 text-left text-sm transition-colors hover:border-ink/50"
            >
              <span className="shrink-0 rounded bg-ink px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-volt uppercase">dev</span>
              <span className="text-muted">
                WhatsApp isn&apos;t connected, so here&apos;s your code: <b className="font-mono text-ink">{devCode}</b>
              </span>
              <Wand2 className="ml-auto size-4 shrink-0 text-muted" aria-label="Tap to fill" />
            </button>
          ) : null}

          {expired ? (
            <Button
              variant="volt"
              size="lg"
              className="mt-4 w-full tabular-nums"
              loading={sending}
              disabled={left > 0}
              onClick={() => void requestCode()}
            >
              {left > 0 ? `Send a new code in ${mmss(left)}` : "Send a new code"}
            </Button>
          ) : (
            <>
              <Button type="submit" variant="volt" size="lg" className="mt-4 w-full" loading={verifying} disabled={code.length !== LEN}>
                Verify &amp; continue
              </Button>

              <div className="mt-4 text-center text-sm">
                {left > 0 ? (
                  <span className="text-muted tabular-nums">Resend code in {mmss(left)}</span>
                ) : (
                  <button
                    type="button"
                    className="min-h-11 px-2 font-semibold underline decoration-ink/30 underline-offset-4 hover:decoration-ink disabled:opacity-50"
                    onClick={() => void requestCode()}
                    disabled={sending}
                  >
                    {sending ? "Sending…" : "Didn't get it? Resend code"}
                  </button>
                )}
              </div>
            </>
          )}
        </form>
      )}
    </div>
  );
}
