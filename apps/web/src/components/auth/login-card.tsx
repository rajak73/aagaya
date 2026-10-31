"use client";

import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { Check, LockKeyhole } from "lucide-react";
import { keys } from "@/lib/api";
import { SectionLabel } from "@/components/ui/bits";
import { OtpLogin } from "./otp-login";

const POINTS = ["One code on WhatsApp, you're in", "Your watchlist, synced everywhere", "Alerts on WhatsApp, Telegram, push or email"];

export function LoginCard({ next, reason }: { next: string; reason?: string | null }) {
  const router = useRouter();
  const { mutate } = useSWRConfig();

  return (
    <div className="flex-1">
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 items-center gap-10 px-5 py-10 sm:px-6 sm:py-20 lg:grid-cols-[1fr_440px] lg:gap-20 lg:px-8">
        <div className="hidden lg:block">
          <SectionLabel>No password. Ever.</SectionLabel>
          <h1 className="display mt-4 text-[80px]">
            Welcome
            <br />
            back.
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

        <div className="surface min-w-0 rounded-3xl p-5 shadow-e2 sm:p-8">
          {reason ? (
            <p role="status" className="mb-5 flex items-center gap-2 rounded-xl bg-paper-2/70 px-3.5 py-2.5 text-sm font-medium">
              <LockKeyhole className="size-4 shrink-0" aria-hidden /> {reason}
            </p>
          ) : null}
          <h1 className="display text-[36px] lg:hidden">Welcome back.</h1>
          <h2 className="hidden text-2xl font-semibold tracking-[-0.02em] lg:block">Log in</h2>
          <p className="mt-2 mb-6 text-[15px] text-muted">Enter your number — we&apos;ll WhatsApp you a 6‑digit code.</p>
          <OtpLogin
            onSuccess={async (user) => {
              await mutate(keys.me, { user }, { revalidate: false });
              toast(`You're in${user.name ? `, ${user.name}` : ""}! 👋`);
              router.replace(next);
              router.refresh();
            }}
          />
        </div>
      </div>
    </div>
  );
}
