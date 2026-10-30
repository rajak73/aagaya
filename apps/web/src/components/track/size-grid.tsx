"use client";

import { motion } from "motion/react";
import { Check, Flame } from "lucide-react";
import type { VariantDTO } from "@/lib/contracts";
import { isSoldOut } from "@/lib/product";
import { cn } from "@/lib/utils";

export { isSoldOut };

/**
 * Size chips. Sold-out sizes are toggleable (watch them); in-stock sizes are shown as available,
 * and only become selectable when `inStockSelectable` (a price target below the current price).
 */
export function SizeGrid({
  variants,
  selected,
  onToggle,
  inStockSelectable = false,
  className,
}: {
  variants: VariantDTO[];
  selected: Set<number>;
  onToggle: (v: VariantDTO) => void;
  inStockSelectable?: boolean;
  className?: string;
}) {
  return (
    <ul className={cn("grid grid-cols-3 gap-2.5", className)} role="list">
      {variants.map((v) => {
        const soldOut = isSoldOut(v);
        const selectable = soldOut || inStockSelectable;
        const isOn = selected.has(v.id) && selectable;
        const sub = soldOut
          ? v.watcherCount > 0
            ? `${v.watcherCount} waiting`
            : v.isActive
              ? "Sold out"
              : "Not listed"
          : inStockSelectable
            ? "Price alert"
            : "In stock";
        return (
          <li key={v.id} className="relative">
            <motion.button
              type="button"
              onClick={() => selectable && onToggle(v)}
              aria-pressed={selectable ? isOn : undefined}
              aria-disabled={!selectable || undefined}
              aria-label={`${v.sizeLabel}, ${soldOut ? "sold out" : "in stock"}${v.watcherCount ? `, ${v.watcherCount} people waiting` : ""}${isOn ? ", selected" : ""}`}
              whileTap={selectable ? { scale: 0.9 } : undefined}
              animate={isOn ? { scale: [1, 1.1, 1], rotate: [0, -3, 0] } : { scale: 1, rotate: 0 }}
              transition={{ duration: 0.32, ease: [0.2, 0.9, 0.3, 1.3] }}
              className={cn(
                "relative flex min-h-[68px] w-full flex-col items-center justify-center rounded-2xl border-2 px-2 py-2.5 text-center transition-[background-color,border-color,box-shadow] duration-150",
                isOn
                  ? "border-ink bg-volt shadow-hard-sm"
                  : soldOut
                    ? "border-dashed border-ink/35 bg-paper hover:border-solid hover:border-ink hover:bg-card"
                    : selectable
                      ? "border-ink/25 bg-card hover:border-ink"
                      : "cursor-default border-mint/40 bg-mint-soft/50",
              )}
            >
              <span className={cn("text-[17px] leading-tight font-bold tracking-tight", soldOut && !isOn && "text-ink/70")}>
                {v.sizeLabel}
              </span>
              <span
                className={cn(
                  "mt-1 inline-flex items-center gap-1 text-[11px] font-semibold",
                  isOn ? "text-ink" : soldOut ? (v.watcherCount > 0 ? "text-hot-ink" : "text-muted") : "text-mint-ink",
                )}
              >
                {soldOut && v.watcherCount > 0 ? <Flame className="size-3" aria-hidden /> : null}
                {!soldOut && !inStockSelectable ? <span className="size-1.5 rounded-full bg-mint" aria-hidden /> : null}
                {sub}
              </span>
              {isOn ? (
                <motion.span
                  initial={{ scale: 0, rotate: -45 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 600, damping: 18 }}
                  className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border-2 border-ink bg-ink text-volt"
                  aria-hidden
                >
                  <Check className="size-3.5" strokeWidth={3.5} />
                </motion.span>
              ) : null}
            </motion.button>
          </li>
        );
      })}
    </ul>
  );
}
