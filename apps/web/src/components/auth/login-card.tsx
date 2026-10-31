"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { ArrowRight, Check, LockKeyhole } from "lucide-react";
import { keys } from "@/lib/api";
import { useWaitlistMode } from "@/lib/app-config";
import { SectionLabel } from "@/components/ui/bits";
import { LinkButton } from "@/components/ui/button";
import { GuestButton, OrDivider } from "./guest-button";
import { OtpLogin } from "./otp-login";

const POINTS = ["One code on WhatsApp, you're in", "Your watchlist, synced everywhere", "Alerts on WhatsApp, Telegram, push or email"];

/**
 * /login. `otp` false (pre-launch production: no WhatsApp to deliver codes): accounts open at launch,
 * so lead with the guest demo and the waitlist, and keep the phone form one tap away for the team
 * (the founder's admin code is printed in the server log).
 */
export function LoginCard({ next, reason, otp }: { next: string; reason?: string | null; otp: boolean }) {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const waitlist = useWaitlistMode();

  const done = async (name: string | null) => {
    toast(`You're in${name ? `, ${name}` : ""}! 👋`);
    router.replace(next);
    router.refresh();
  };

  const phoneForm = (
    <OtpLogin
      onSuccess={async (user) => {
        await mutate(keys.me, { user }, { revalidate: false });
        await done(user.name);
      }}
    />
  );

  return (
    <div className="flex-1">
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 items-center gap-10 px-5 py-10 sm:px-6 sm:py-20 lg:grid-cols-[1fr_440px] lg:gap-20 lg:px-8">
        <div className="hidden lg:block">
          <SectionLabel>No password. Ever.</SectionLabel>
          <h1 className="display mt-4 text-[80px]">
            Ek code.
            <br />
            Bas.
          </h1>
          <ul className="mt-8 space-y-3.5 text-[17px] text-ink/80">
            {POINTS.map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-volt">
                  <Check className="size-3.5" strokeWidth={3} aria-hidden />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="surface mx-auto w-full max-w-[480px] min-w-0 rounded-3xl p-5 shadow-e2 sm:p-8 lg:max-w-none">
          {reason ? (
            <p role="status" className="mb-5 flex items-center gap-2 rounded-xl bg-paper-2/70 px-3.5 py-2.5 text-sm font-medium">
              <LockKeyhole className="size-4 shrink-0" aria-hidden /> {reason}
            </p>
          ) : null}

          {otp ? (
            <>
              <h1 className="display text-[36px] lg:hidden">Log in</h1>
              <h2 className="hidden text-2xl font-semibold tracking-[-0.02em] lg:block">Log in or sign up</h2>
              <p className="mt-2 mb-6 text-[15px] text-muted">
                New or returning, it&apos;s the same: enter your number and we&apos;ll WhatsApp you a 6&#8209;digit code.
              </p>
              {phoneForm}
              <OrDivider className="my-5" />
              <GuestButton variant="outline" size="lg" className="w-full" onDone={() => router.push("/demo-store")}>
                Try the demo as a guest
              </GuestButton>
            </>
          ) : (
            <>
              <h1 className="display text-[36px] lg:hidden">Accounts open at launch</h1>
              <h2 className="hidden text-2xl font-semibold tracking-[-0.02em] lg:block">Accounts open at launch</h2>
              <p className="mt-2 text-[15px] leading-[22px] text-muted">
                Logging in needs a WhatsApp code, and WhatsApp goes live on launch day. Until then, the demo works end to end
                without an account.
              </p>
              <div className="mt-6 grid gap-2.5">
                <GuestButton size="lg" className="w-full" onDone={() => router.push("/demo-store")}>
                  Try the demo as a guest <ArrowRight aria-hidden />
                </GuestButton>
                {waitlist ? (
                  <LinkButton href="/#join" variant="outline" size="lg">
                    Join the waitlist
                  </LinkButton>
                ) : null}
              </div>
              <details className="mt-6 border-t border-line pt-3">
                <summary className="flex min-h-11 cursor-pointer list-none items-center text-[13px] font-semibold text-muted hover:text-ink">
                  On the team? Log in with your number
                </summary>
                <div className="pt-3">{phoneForm}</div>
              </details>
            </>
          )}
          <p className="mt-6 text-center text-[12px] leading-4 text-faint">
            By continuing you agree to our{" "}
            <Link href="/terms" className="font-medium text-muted underline decoration-ink/20 underline-offset-2 hover:text-ink">
              Terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="font-medium text-muted underline decoration-ink/20 underline-offset-2 hover:text-ink">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
