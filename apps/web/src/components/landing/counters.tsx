"use client";

import { animate, useInView } from "motion/react";
import { useEffect, useRef } from "react";
import type { PublicStatsDTO } from "@/lib/contracts";
import { usePrefersReducedMotion } from "@/lib/hooks";

function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fmt = (n: number) => Math.round(n).toLocaleString("en-IN");
    if (!inView || reduced || value === 0) {
      el.textContent = fmt(value);
      return;
    }
    const controls = animate(0, value, {
      duration: Math.min(2.2, 0.8 + Math.log10(value + 1) * 0.4),
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => (el.textContent = fmt(v)),
    });
    return () => controls.stop();
  }, [inView, reduced, value]);

  return (
    <span ref={ref} className="tabular-nums">
      {value.toLocaleString("en-IN")}
    </span>
  );
}

const ITEMS: { key: keyof PublicStatsDTO; label: string; sub: string }[] = [
  { key: "activeWatches", label: "Sizes being watched", sub: "right now" },
  { key: "productsTracked", label: "Listings tracked", sub: "across stores" },
  { key: "restocksDetected", label: "Restocks caught", sub: "and counting" },
  { key: "alertsSent", label: "Alerts sent", sub: "“Aa gaya!” moments" },
];

export function Counters({ stats }: { stats: PublicStatsDTO }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl border-2 border-paper/20 bg-paper/20 lg:grid-cols-4">
      {ITEMS.map((it, i) => (
        <div key={it.key} className="flex flex-col justify-between gap-6 bg-ink p-5 sm:p-7">
          <dt className="text-sm leading-snug text-paper/65">
            <span className="block font-semibold text-paper">{it.label}</span>
            {it.sub}
          </dt>
          <dd className={i === 2 ? "display text-[44px] text-volt sm:text-6xl" : "display text-[44px] text-paper sm:text-6xl"}>
            <CountUp value={stats[it.key]} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
