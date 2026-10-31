"use client";

import { motion } from "motion/react";
import { Check } from "lucide-react";
import type { WaitlistStatsDTO } from "@/lib/contracts";
import { useAppConfig } from "@/lib/app-config";
import { foundingPhase, useWaitlistStats } from "@/lib/waitlist";
import { cn } from "@/lib/utils";

/**
 * "Founding 100" progress. Three phases, so low counts never look empty:
 * - early (0–9): no tally, the pitch is position ("You could be #4")
 * - filling (10–99): a real bar + spots left
 * - full (goal reached): celebratory, "join to be next in line"
 */
export function FoundingProgress({
  initial,
  tone = "light",
  className,
}: {
  initial?: WaitlistStatsDTO | null;
  tone?: "light" | "dark";
  className?: string;
}) {
  const { waitlistGoal } = useAppConfig();
  const { data, error } = useWaitlistStats(initial);
  const dark = tone === "dark";

  // Unknown (first load failed): no numbers at all, just the offer.
  if (!data) {
    return (
      <div className={cn("flex items-center justify-between gap-3 text-[13px]", className)} aria-busy={!error || undefined}>
        <span className={cn("font-semibold", dark ? "text-paper" : "text-ink")}>Founding {waitlistGoal}</span>
        <span className={dark ? "text-paper/60" : "text-muted"}>{error ? "Spots open" : " "}</span>
      </div>
    );
  }

  const goal = data.goal || waitlistGoal;
  const phase = foundingPhase({ total: data.total, goal });
  const pct = phase === "full" ? 100 : phase === "early" ? Math.max(4, (data.total / goal) * 100) : (data.total / goal) * 100;

  const right =
    phase === "full"
      ? `${data.total.toLocaleString("en-IN")} in line`
      : phase === "early"
        ? `You could be #${data.total + 1}`
        : `${data.foundingSpotsLeft.toLocaleString("en-IN")} spots left`;

  const sub =
    phase === "full"
      ? "All founding spots are taken. Join now to be next in line."
      : phase === "early"
        ? "Doors just opened. The earlier you join, the better your spot."
        : `${data.total.toLocaleString("en-IN")} people already in line.`;

  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-3 text-[13px] leading-[18px]">
        <span className={cn("inline-flex items-center gap-1.5 font-semibold", dark ? "text-paper" : "text-ink")}>
          {phase === "full" ? (
            <span className="grid size-4 place-items-center rounded-full bg-volt text-ink" aria-hidden>
              <Check className="size-3" strokeWidth={3} />
            </span>
          ) : null}
          {phase === "full" ? `Founding ${goal} is full` : `Founding ${goal}`}
        </span>
        <span className={cn("font-semibold tabular-nums", dark ? "text-volt" : "text-ink")}>{right}</span>
      </div>
      <div
        className={cn("relative mt-2 h-1.5 overflow-hidden rounded-full", dark ? "bg-paper/15" : "bg-paper-2")}
        role="progressbar"
        aria-label={`Founding ${goal} spots taken`}
        aria-valuemin={0}
        aria-valuemax={goal}
        aria-valuenow={Math.min(data.total, goal)}
        aria-valuetext={phase === "full" ? "All founding spots taken" : `${data.total} of ${goal} founding spots taken`}
      >
        <motion.div
          className={cn("absolute inset-y-0 left-0 rounded-full", dark ? "bg-volt" : phase === "full" ? "bg-ink" : "bg-ink")}
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1], delay: 0.15 }}
        />
      </div>
      <p className={cn("mt-2 text-[13px] leading-[18px]", dark ? "text-paper/60" : "text-muted")}>{sub}</p>
    </div>
  );
}
