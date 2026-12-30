"use client";

import { motion } from "motion/react";
import { BellRing, Check, Flame } from "lucide-react";
import type { WatchStatus } from "@aagaya/shared";
import type { VariantDTO } from "@/lib/contracts";
import { colorGroups, isSoldOut } from "@/lib/product";
import { cn } from "@/lib/utils";

export { isSoldOut };

/** Size cells in store order, under a heading per colour when the listing has several. */
export function SizeGroups({
  variants,
  className,
  listClassName,
  children,
}: {
  variants: VariantDTO[];
  className?: string;
  listClassName?: string;
  children: (v: VariantDTO) => React.ReactNode;
}) {
  return (
    <div className={cn("space-y-5", className)}>
      {colorGroups(variants).map((g) => (
        <div key={g.color ?? ""}>
          {g.color ? <h3 className="mb-2 text-sm font-semibold">{g.color}</h3> : null}
          <ul className={cn("grid grid-cols-3 gap-2", listClassName)} role="list">
            {g.variants.map((v) => (
              <li key={v.id} className="relative">
                {children(v)}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Size chips. Sold-out sizes are toggleable (watch them); in-stock sizes are shown as available,
 * and only become selectable when `inStockSelectable` (a price target below the current price).
 * `watching` marks sizes the viewer already watches; their own watch isn't counted in "N waiting".
 */
export function SizeGrid({
  variants,
  selected,
  onToggle,
  inStockSelectable = false,
  watching,
  className,
  listClassName,
}: {
  variants: VariantDTO[];
  selected: Set<number>;
  onToggle: (v: VariantDTO) => void;
  inStockSelectable?: boolean;
  /** variant id -> the viewer's own watch status (active / paused). */
  watching?: ReadonlyMap<number, WatchStatus>;
  className?: string;
  listClassName?: string;
}) {
  return (
    <SizeGroups variants={variants} className={className} listClassName={listClassName}>
      {(v) => {
        const soldOut = isSoldOut(v);
        const selectable = soldOut || inStockSelectable;
        const isOn = selected.has(v.id) && selectable;
        const mine = watching?.get(v.id);
        // Strangers only: the viewer's own active watch isn't "someone waiting".
        const others = Math.max(0, v.watcherCount - (mine === "active" ? 1 : 0));
        const youWatch = soldOut && !isOn && mine !== undefined;
        const sub = youWatch
          ? mine === "paused"
            ? "Watching · paused"
            : "You're watching"
          : soldOut
            ? others > 0
              ? `${others} waiting`
              : v.isActive
                ? "Sold out"
                : "Not listed"
            : inStockSelectable
              ? "Price alert"
              : "In stock";
        return (
          <motion.button
            type="button"
            onClick={() => selectable && onToggle(v)}
            aria-pressed={selectable ? isOn : undefined}
            aria-disabled={!selectable || undefined}
            aria-label={`${v.sizeLabel}${v.colorLabel ? ` in ${v.colorLabel}` : ""}, ${soldOut ? "sold out" : "in stock"}${mine ? ", you're watching it" : ""}${others ? `, ${others} ${others === 1 ? "person" : "people"} waiting` : ""}${isOn ? ", selected" : ""}`}
            whileTap={selectable ? { scale: 0.95 } : undefined}
            animate={isOn ? { scale: [1, 1.04, 1] } : { scale: 1 }}
            transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
            className={cn(
              "relative flex min-h-16 w-full flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition-[background-color,border-color,box-shadow] duration-150",
              isOn
                ? "border-ink bg-volt shadow-[inset_0_0_0_1px_var(--color-ink)]"
                : soldOut
                  ? "border-dashed border-ink/30 bg-paper hover:border-solid hover:border-ink/50 hover:bg-card"
                  : selectable
                    ? "border-line-strong bg-card hover:border-ink/50"
                    : "cursor-default border-mint/30 bg-mint-soft/60",
              youWatch && "border-solid border-ink/40 bg-card",
            )}
          >
            <span className={cn("text-base leading-tight font-semibold tracking-[-0.01em]", soldOut && !isOn && "text-ink/70")}>
              {v.sizeLabel}
            </span>
            <span
              className={cn(
                "mt-1 inline-flex items-center gap-1 text-xs font-medium",
                isOn || youWatch ? "text-ink" : soldOut ? (others > 0 ? "text-hot-ink" : "text-muted") : "text-mint-ink",
              )}
            >
              {youWatch ? <BellRing className="size-3" aria-hidden /> : null}
              {soldOut && !youWatch && others > 0 ? <Flame className="size-3" aria-hidden /> : null}
              {!soldOut && !inStockSelectable ? <span className="size-1.5 rounded-full bg-mint" aria-hidden /> : null}
              {sub}
            </span>
            {isOn ? (
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 600, damping: 24 }}
                className="absolute -top-2 -right-2 grid size-5 place-items-center rounded-full bg-ink text-volt ring-2 ring-paper"
                aria-hidden
              >
                <Check className="size-3" strokeWidth={3.5} />
              </motion.span>
            ) : null}
          </motion.button>
        );
      }}
    </SizeGroups>
  );
}
