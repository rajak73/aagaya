"use client";

import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { BellRing, Check, LockKeyhole } from "lucide-react";
import { keys } from "@/lib/api";
import { Sticker } from "@/components/ui/bits";
import { OtpLogin } from "./otp-login";

export function LoginCard({ next, reason }: { next: string; reason?: string | null }) {
  const router = useRouter();
  const { mutate } = useSWRConfig();

  return (
    <div className="bg-dots flex-1">
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 items-center gap-10 px-4 py-10 sm:px-6 sm:py-16 lg:grid-cols-[1fr_440px] lg:gap-16">
        <div className="hidden lg:block">
          <Sticker rotate={-4}>
            <BellRing className="size-3.5" aria-hidden /> No password. Ever.
          </Sticker>
          <h1 className="display mt-6 text-[110px]">
            Welcome
            <br />
            back.
          </h1>
          <ul className="mt-8 space-y-3 text-lg">
            {["One code on WhatsApp, you're in", "Your watchlist, synced everywhere", "Alerts on WhatsApp, Telegram, push or email"].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-ink bg-volt">
                  <Check className="size-4" strokeWidth={3} aria-hidden />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0 rounded-[32px] border-2 border-ink bg-card p-5 shadow-hard sm:p-8 sm:shadow-hard-lg">
          {reason ? (
            <p
              role="status"
              className="mb-4 flex items-center gap-2 rounded-xl border-2 border-ink bg-volt-soft px-3 py-2 text-sm font-semibold"
            >
              <LockKeyhole className="size-4 shrink-0" aria-hidden /> {reason}
            </p>
          ) : null}
          <h1 className="display text-5xl lg:text-[42px]">
            <span className="lg:hidden">Welcome back.</span>
            <span className="hidden lg:inline">Log in</span>
          </h1>
          <p className="mt-2 mb-6 text-[15px] text-muted">Enter your number — we&apos;ll WhatsApp you a 6-digit code.</p>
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
