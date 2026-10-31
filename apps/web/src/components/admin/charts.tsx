"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/*
 * Small, dependency-free admin charts. One series = one hue: ink marks on card, a warm grey for
 * de-emphasised bars, a paper-2 track. SVG fills (not CSS backgrounds) so bars survive printing,
 * and every value is also printed as text, so nothing depends on colour alone.
 */
const INK = "#121210";
const QUIET = "#a39c89";
const TRACK = "#ebe6d7";
const BASELINE = "#cfc8b4";
const STUB = "#ddd6c3";

/** Width of an element, kept in sync with ResizeObserver (null until measured). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // ResizeObserver reports the initial size as soon as it starts observing.
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A rounded-end meter: track + fill. `value` is 0–1. */
export function Meter({
  value,
  height = 8,
  quiet,
  className,
  label,
}: {
  value: number;
  height?: number;
  quiet?: boolean;
  className?: string;
  /** Accessible description; the visible number lives next to the meter. */
  label?: string;
}) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  const shown = pct > 0 ? Math.max(pct, 1.2) : 0;
  return (
    <svg
      className={cn("block w-full overflow-visible", className)}
      height={height}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <rect x="0" y="0" width="100%" height={height} rx={height / 2} fill={TRACK} />
      {shown > 0 ? <rect x="0" y="0" width={`${shown}%`} height={height} rx={height / 2} fill={quiet ? QUIET : INK} /> : null}
    </svg>
  );
}

export interface ShareRow {
  key: string;
  label: React.ReactNode;
  count: number;
  /** Ink (true) vs. the quiet grey (false). Defaults to ink. */
  emphasis?: boolean;
  /** Small inline tag after the label (e.g. "Add next"). */
  tag?: React.ReactNode;
}

/**
 * Horizontal share bars: label + direct value ("12 · 34%") on one line, the bar under it.
 * `total` is the base for percentages (pass the number of people who answered).
 */
export function ShareBars({ rows, total, className }: { rows: ShareRow[]; total: number; className?: string }) {
  return (
    <ul className={cn("space-y-3.5", className)}>
      {rows.map((r) => {
        const share = total > 0 ? r.count / total : 0;
        return (
          <li key={r.key}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className={cn("truncate", r.emphasis === false ? "text-muted" : "font-medium text-ink")}>{r.label}</span>
                {r.tag}
              </span>
              <span className="shrink-0 tabular-nums">
                <span className={cn("font-semibold", r.count === 0 && "font-normal text-faint")}>{r.count.toLocaleString("en-IN")}</span>
                <span className="text-muted"> · {Math.round(share * 100)}%</span>
              </span>
            </div>
            <Meter value={share} height={6} quiet={r.emphasis === false} className="mt-1.5" />
          </li>
        );
      })}
    </ul>
  );
}

const dayFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const longDayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
/** "YYYY-MM-DD" (an IST date) -> a Date at IST midnight. */
const istDate = (d: string) => new Date(`${d}T00:00:00+05:30`);
export const shortDay = (d: string) => dayFmt.format(istDate(d));
export const longDay = (d: string) => longDayFmt.format(istDate(d));

/**
 * Daily columns (oldest first). Zero days keep a short stub on the baseline so the day cadence
 * stays readable; the peak and today are labelled directly; hover/touch shows the exact day.
 */
export function DailyColumns({ data, height = 132 }: { data: { date: string; count: number }[]; height?: number }) {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const width = measured ?? 640;
  const n = data.length;
  if (n === 0) return null;

  const top = 22; // room for the cap labels
  const axis = 24; // x-axis label band
  const base = top + height;
  const slot = width / n;
  const barW = Math.max(3, Math.min(24, slot * 0.62));
  const max = Math.max(1, ...data.map((d) => d.count));
  const last = n - 1;
  let peak = 0;
  data.forEach((d, i) => {
    if (d.count >= data[peak].count) peak = i;
  });
  const labelled = new Set<number>();
  if (data[last].count > 0 || data[peak].count === 0) labelled.add(last);
  if (data[peak].count > 0 && (Math.abs(peak - last) * slot > 36 || !labelled.has(last))) labelled.add(peak);

  // Weekly ticks counted back from today, so "Today" always anchors the right edge.
  const ticks = [last, last - 7, last - 14, last - 21, last - 28].filter((i) => i >= 0);
  const total = data.reduce((s, d) => s + d.count, 0);
  const summary = `Daily sign-ups, last ${n} days: ${total} in total, peak ${data[peak].count} on ${shortDay(data[peak].date)}, ${data[last].count} today.`;

  const cx = (i: number) => slot * i + slot / 2;
  const barPath = (i: number, h: number) => {
    const x = cx(i) - barW / 2;
    const y = base - h;
    const r = Math.min(4, barW / 2, h);
    return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + barW - r}Q${x + barW},${y} ${x + barW},${y + r}V${base}Z`;
  };

  return (
    <div ref={ref} className="relative w-full select-none">
      <svg width={width} height={base + axis} role="img" aria-label={summary} className="block overflow-visible font-sans">
        {hover !== null ? <rect x={slot * hover + 1} y={top - 6} width={slot - 2} height={height + 6} rx={6} fill={TRACK} opacity={0.7} /> : null}
        <line x1={0} x2={width} y1={base + 0.5} y2={base + 0.5} stroke={BASELINE} strokeWidth={1} />
        {data.map((d, i) =>
          d.count > 0 ? (
            <path key={d.date} d={barPath(i, Math.max(3, (d.count / max) * height))} fill={INK} />
          ) : (
            <rect key={d.date} x={cx(i) - barW / 2} y={base - 2} width={barW} height={2} rx={1} fill={STUB} />
          ),
        )}
        {[...labelled].map((i) => {
          const h = data[i].count > 0 ? Math.max(3, (data[i].count / max) * height) : 2;
          return (
            <text
              key={`l${i}`}
              x={Math.min(Math.max(cx(i), 10), width - 10)}
              y={base - h - 7}
              textAnchor="middle"
              className="fill-ink text-[12px] font-semibold tabular-nums"
            >
              {data[i].count}
            </text>
          );
        })}
        {ticks.map((i) => (
          <text
            key={`t${i}`}
            x={i === last ? width : i === 0 && cx(0) < 24 ? 0 : cx(i)}
            y={base + 17}
            textAnchor={i === last ? "end" : i === 0 && cx(0) < 24 ? "start" : "middle"}
            className="fill-muted text-[12px]"
          >
            {i === last ? "Today" : shortDay(data[i].date)}
          </text>
        ))}
        {/* hit targets: the whole day slot, full height */}
        {data.map((d, i) => (
          <rect
            key={`h${d.date}`}
            x={slot * i}
            y={0}
            width={slot}
            height={base}
            fill="transparent"
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover((h) => (h === i ? null : h))}
            onPointerDown={() => setHover(i)}
          />
        ))}
      </svg>
      {hover !== null ? (
        <div
          role="status"
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg bg-ink px-2.5 py-1.5 text-xs whitespace-nowrap text-paper shadow-e2"
          style={{ left: Math.min(Math.max(cx(hover), 64), width - 64), top: -14 }}
        >
          <span className="text-paper/70">{longDay(data[hover].date)}</span>
          <span className="ml-2 font-semibold tabular-nums">
            {data[hover].count} {data[hover].count === 1 ? "sign-up" : "sign-ups"}
          </span>
        </div>
      ) : null}
    </div>
  );
}
