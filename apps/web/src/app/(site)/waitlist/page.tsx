import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, FlaskConical, TriangleAlert } from "lucide-react";
import { WaitlistHeading } from "@/components/waitlist/waitlist-heading";
import { AttributionCapture, WaitlistPanel } from "@/components/waitlist/waitlist-panel";
import { safely } from "@/lib/safe";
import { firstParam } from "@/lib/utils";
import { getMyWaitlistEntry, getWaitlistStats } from "@/server/data";

export const metadata: Metadata = {
  title: "Your spot on the waitlist",
  description: "Check your place in line for AaGaya, share your link to move up, and tell us where you shop.",
  robots: { index: false },
};

export default async function WaitlistPage(props: PageProps<"/waitlist">) {
  const sp = await props.searchParams;
  const claimInvalid = firstParam(sp.claim) === "invalid";
  const [entry, stats] = await Promise.all([
    safely("getMyWaitlistEntry", getMyWaitlistEntry, null),
    safely("getWaitlistStats", getWaitlistStats, null),
  ]);
  return (
    <div className="mx-auto w-full max-w-xl px-5 pt-8 pb-16 sm:px-6 sm:pt-14 sm:pb-24">
      <AttributionCapture />
      {claimInvalid && !entry ? (
        <div role="status" className="mb-8 flex items-start gap-3 rounded-2xl bg-hot-soft p-4 text-ink">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-hot-ink" aria-hidden />
          <div className="min-w-0">
            <p className="text-[15px] font-semibold">That spot link didn&apos;t work</p>
            <p className="mt-0.5 text-sm leading-5 text-ink/75">
              It may be mistyped, or that spot has left the list. Enter your number below: if you&apos;re already on the list we&apos;ll
              help you bring your spot back.
            </p>
          </div>
        </div>
      ) : null}
      <WaitlistHeading initialEntry={entry} />
      <WaitlistPanel initialEntry={entry} stats={stats} showLeave className="mt-8" />
      <Link
        href="/demo-store"
        className="surface group mt-4 flex items-center gap-4 rounded-2xl p-4 transition-shadow hover:shadow-e2 sm:p-5"
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-ink text-volt" aria-hidden>
          <FlaskConical className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">While you wait, try the demo</span>
          <span className="block text-[13px] leading-[18px] text-muted">Watch a sold-out size, restock it yourself, get the alert.</span>
        </span>
        <ArrowRight className="size-5 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
      </Link>
    </div>
  );
}
