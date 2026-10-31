"use client";

import { animate, useInView } from "motion/react";
import { useEffect, useRef } from "react";
import type { PublicStatsDTO } from "@/lib/contracts";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { COUNTER_MIN } from "./counter-rules";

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

interface Item {
  key: keyof PublicStatsDTO;
  label: string;
  sub: string;
  /** Shown until the live number reaches COUNTER_MIN. */
  fallback: (storeCount: number) => { label: string; value: string; sub: string };
}

const ITEMS: Item[] = [
  {
    key: "activeWatches",
    label: "Sizes being watched",
    sub: "right now",
    fallback: () => ({ label: "Every listing checked", value: "1–5 min", sub: "round the clock, no refreshing" }),
  },
  {
    key: "productsTracked",
    label: "Listings tracked",
    sub: "across stores",
    fallback: (n) => ({ label: "Stores live", value: String(n), sub: "Myntra, AJIO + sneaker shops" }),
  },
  {
    key: "restocksDetected",
    label: "Restocks caught",
    sub: "and counting",
    fallback: () => ({ label: "Ways to get pinged", value: "4", sub: "WhatsApp, Telegram, push, email" }),
  },
  {
    key: "alertsSent",
    label: "Alerts sent",
    sub: "“Aa gaya!” moments",
    fallback: () => ({ label: "Cost to you", value: "₹0", sub: "free for shoppers, always" }),
  },
];

export function Counters({ stats, storeCount }: { stats: PublicStatsDTO; storeCount: number }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-paper/10 bg-paper/10 lg:grid-cols-4">
      {ITEMS.map((it, i) => {
        const live = stats[it.key] >= COUNTER_MIN;
        const f = live ? null : it.fallback(storeCount);
        return (
          <div key={it.key} className="flex flex-col justify-between gap-6 bg-ink p-5 sm:p-6">
            <dt className="text-sm leading-5 text-paper/60">
              <span className="block font-semibold text-paper">{f ? f.label : it.label}</span>
              {f ? f.sub : it.sub}
            </dt>
            <dd className={i === 2 ? "text-[36px] leading-10 font-semibold tracking-[-0.025em] text-volt tabular-nums sm:text-5xl" : "text-[36px] leading-10 font-semibold tracking-[-0.025em] text-paper tabular-nums sm:text-5xl"}>
              {f ? f.value : <CountUp value={stats[it.key]} />}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
