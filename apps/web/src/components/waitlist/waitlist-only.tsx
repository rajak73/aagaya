"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Clock3, Link2 } from "lucide-react";
import { api } from "@/lib/api";
import { SectionLabel } from "@/components/ui/bits";
import { hostOf } from "@/lib/copy";
import { useWaitlistMe } from "@/lib/waitlist";
import { WaitlistPanel } from "./waitlist-panel";

/**
 * /track (or a watch) answered WAITLIST_ONLY: real stores open at launch. Turn the dead end into
 * a sign-up with their link already in the form, and point at the demo, which works today.
 */
export function WaitlistOnlyView({ url }: { url: string }) {
  const { entry } = useWaitlistMe();
  const host = hostOf(url);
  // Already on the list: attach this link to their spot (once), so it's the one we track at launch.
  const [saved, setSaved] = useState(false);
  const attached = useRef(false);
  useEffect(() => {
    if (!entry || !host || attached.current) return;
    attached.current = true;
    api.updateWaitlistMe({ wantedUrl: url }).then(
      () => setSaved(true),
      () => {}, // non-essential; they can paste it again later
    );
  }, [entry, host, url]);

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pt-8 pb-16 sm:px-6 sm:pt-14 sm:pb-24 lg:px-8">
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_460px] lg:gap-16">
        <div className="min-w-0 lg:pt-4">
          <SectionLabel>Pre-launch</SectionLabel>
          <h1 className="display mt-3 text-[40px] sm:text-[56px]">
            We&apos;re not live
            <br />
            yet. Almost.
          </h1>
          <p className="mt-4 max-w-[30em] text-[17px] leading-[26px] text-muted">
            {entry
              ? "You're already on the list, and we've saved this link to your spot. The day we launch, we'll WhatsApp you and start tracking it."
              : "Tracking real stores opens at launch. Join the waitlist and we'll track this for you on day one — your link is already in the form."}
          </p>

          <div className="surface mt-6 flex items-center gap-3 rounded-2xl p-3 pr-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-paper-2 text-muted" aria-hidden>
              <Link2 className="size-[18px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold">{host ?? "Your link"}</span>
              <span className="block truncate font-mono text-[12px] text-muted" title={url}>
                {url}
              </span>
            </span>
            <span className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md bg-paper-2 px-2 text-xs font-semibold text-ink">
              {saved ? (
                <>
                  <Check className="size-3.5" aria-hidden /> Saved
                </>
              ) : (
                <>
                  <Clock3 className="size-3.5" aria-hidden /> At launch
                </>
              )}
            </span>
          </div>

          <div className="mt-10 border-t border-line pt-6">
            <p className="text-[15px] font-semibold">Can&apos;t wait? The demo works today.</p>
            <p className="mt-1 max-w-[30em] text-sm leading-5 text-muted">
              Watch a sold-out size in our pretend store, restock it yourself, and feel the alert land.
            </p>
            <Link
              href="/demo-store"
              className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink"
            >
              Open the demo store <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </div>

        <WaitlistPanel defaultUrl={url} survey={false} />
      </div>
    </div>
  );
}
