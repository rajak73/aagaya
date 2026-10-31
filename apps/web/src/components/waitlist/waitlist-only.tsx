"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Clock3, Link2, Vote } from "lucide-react";
import { SectionLabel } from "@/components/ui/bits";
import { api } from "@/lib/api";
import { displayHost } from "@/lib/links";
import { cn } from "@/lib/utils";
import { useWaitlistMe } from "@/lib/waitlist";
import { useDayOneDomains, wantedSummary } from "./spot-card";
import { WaitlistPanel } from "./waitlist-panel";

/**
 * /track (or a watch) answered WAITLIST_ONLY / UNSUPPORTED_STORE pre-launch. Turn the dead end into
 * a sign-up with their link already in the form, be honest about day-one stores, and point at the
 * demo, which works today.
 */
export function WaitlistOnlyView({ url }: { url: string }) {
  const { entry } = useWaitlistMe();
  const dayOne = useDayOneDomains();
  const host = displayHost(url);
  const summary = wantedSummary(url, dayOne);
  const store = summary.store;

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

  const lead = entry
    ? summary.supported
      ? "You're already on the list, and we've saved this link to your spot. The day we launch, we'll WhatsApp you and start tracking it."
      : `You're already on the list. ${store} isn't on our day-one list yet, so we've counted your vote and saved the link to your spot.`
    : summary.supported
      ? "Tracking real stores opens at launch. Join the waitlist and we'll track this for you on day one. Your link is already in the form."
      : `${store} isn't on our day-one list yet. Join and we'll count your vote: the most-asked stores get added first.`;

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pt-8 pb-16 sm:px-6 sm:pt-14 sm:pb-24 lg:px-8">
      {/* One column below lg (minmax(0,1fr) so long links can't widen it), join card second on phones. */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_440px] lg:gap-x-16 lg:gap-y-10">
        <div className="min-w-0 lg:col-start-1 lg:row-start-1 lg:pt-4">
          <SectionLabel>Pre-launch</SectionLabel>
          <h1 className="display mt-3 text-[40px] sm:text-[56px]">
            We&apos;re not live
            <br />
            yet. Almost.
          </h1>
          <p className="mt-4 max-w-[32em] text-[17px] leading-[26px] text-muted">{lead}</p>

          <div className="surface mt-6 flex min-w-0 items-center gap-3 rounded-2xl p-3 pr-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-paper-2 text-muted" aria-hidden>
              <Link2 className="size-[18px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] leading-5 font-semibold break-words">{summary.name}</span>
              <span className="block truncate text-[13px] text-muted" title={url}>
                {host ?? url}
              </span>
            </span>
            <span
              className={cn(
                "inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold whitespace-nowrap",
                saved ? "bg-mint-soft text-mint-ink" : "bg-paper-2 text-ink",
              )}
            >
              {saved ? (
                <>
                  <Check className="size-3.5" aria-hidden /> Saved
                </>
              ) : summary.supported ? (
                <>
                  <Clock3 className="size-3.5" aria-hidden /> Day one
                </>
              ) : (
                <>
                  <Vote className="size-3.5" aria-hidden /> Vote
                </>
              )}
            </span>
          </div>
        </div>

        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <WaitlistPanel defaultUrl={url} survey={false} />
        </div>

        <div className="min-w-0 border-t border-line pt-6 lg:col-start-1 lg:row-start-2">
          <p className="text-[15px] font-semibold">Can&apos;t wait? The demo works today.</p>
          <p className="mt-1 max-w-[30em] text-sm leading-5 text-muted">
            Watch a sold-out size in our pretend store, restock it yourself, and feel the alert land.
          </p>
          <Link
            href="/demo-store"
            className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink"
          >
            Open the demo store <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </div>
    </div>
  );
}
