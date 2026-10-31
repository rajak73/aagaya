"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Skeleton } from "@/components/ui/bits";
import { AnchorButton } from "@/components/ui/button";
import { captureAttribution } from "@/lib/attribution";
import type { WaitlistMeDTO, WaitlistStatsDTO } from "@/lib/contracts";
import { cn } from "@/lib/utils";
import { useWaitlistMe } from "@/lib/waitlist";
import { whatsappShareHref } from "@/lib/waitlist-copy";
import { FoundingProgress } from "./founding-progress";
import { JoinForm } from "./join-form";
import { SpotCard } from "./spot-card";
import { WaitlistSurvey } from "./survey";
import { WaitlistStatus, WhatsAppGlyph } from "./waitlist-status";

/** Remembers ?ref= and utm_* from the landing URL (localStorage, guarded). Renders nothing. */
export function AttributionCapture() {
  useEffect(() => {
    captureAttribution(window.location.search);
  }, []);
  return null;
}

/** The join card: the page's one signature surface (2px ink frame + hard shadow). */
export function JoinCard({
  stats,
  defaultUrl,
  title,
  className,
}: {
  stats?: WaitlistStatsDTO | null;
  defaultUrl?: string;
  title?: React.ReactNode;
  className?: string;
}) {
  // "Already on the list" isn't a sign-up pitch: no "You could be #N" bar there.
  const [already, setAlready] = useState(false);
  return (
    <div className={cn("relative rounded-3xl border-2 border-ink bg-card p-5 shadow-hard sm:p-6", className)}>
      {title ? <div className="mb-5">{title}</div> : null}
      {already ? null : (
        <>
          <FoundingProgress initial={stats} />
          <div className="my-5 h-px bg-line" aria-hidden />
        </>
      )}
      <JoinForm defaultUrl={defaultUrl} onAlreadyJoinedChange={setAlready} />
    </div>
  );
}

/**
 * Join form until the visitor is on the list, then their status (position, referral, survey).
 * `initialEntry` comes from the server (cookie) so a returning visitor never sees the form flash.
 */
export function WaitlistPanel({
  initialEntry,
  stats,
  defaultUrl,
  title,
  survey = true,
  showLeave = false,
  className,
}: {
  initialEntry?: WaitlistMeDTO | null;
  stats?: WaitlistStatsDTO | null;
  defaultUrl?: string;
  title?: React.ReactNode;
  survey?: boolean;
  /** /waitlist only: the "Leave the waitlist" action. */
  showLeave?: boolean;
  className?: string;
}) {
  const { entry, known } = useWaitlistMe(initialEntry);

  return (
    <div id="join" className={cn("scroll-mt-24", className)}>
      <AnimatePresence mode="wait" initial={false}>
        {entry ? (
          <motion.div key="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-4">
            <WaitlistStatus entry={entry} />
            <SpotCard entry={entry} showLeave={showLeave} />
            {survey ? <WaitlistSurvey entry={entry} /> : null}
          </motion.div>
        ) : !known && initialEntry === undefined ? (
          <motion.div key="loading" exit={{ opacity: 0 }}>
            <Skeleton className="h-[460px] rounded-3xl" />
          </motion.div>
        ) : (
          <motion.div key="join" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, y: -8 }}>
            <JoinCard stats={stats} defaultUrl={defaultUrl} title={title} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Final CTA at the bottom of the landing: a one-field join, or "you're in" with the share button. */
export function FinalCta({ initialEntry }: { initialEntry?: WaitlistMeDTO | null }) {
  const { entry } = useWaitlistMe(initialEntry);
  if (entry) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4">
        <p className="text-lg leading-7 text-ink/75">
          <b className="font-semibold text-ink">You&apos;re in. Now get your friends in.</b>{" "}
          <span className="whitespace-nowrap">You&apos;re #{entry.position.toLocaleString("en-IN")}{entry.isFoundingMember ? ", a Founding Member" : ""}.</span>
        </p>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <AnchorButton href={whatsappShareHref(entry.referralUrl)} target="_blank" rel="noopener" variant="whatsapp" size="lg">
            <WhatsAppGlyph /> Share on WhatsApp
          </AnchorButton>
          <Link
            href="/waitlist"
            className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl px-5 font-semibold text-ink hover:bg-ink/5"
          >
            See your spot <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </div>
    );
  }
  return <JoinForm variant="compact" className="mx-auto max-w-xl" />;
}
