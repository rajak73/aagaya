"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { ArrowUpRight, Pause, Play, RotateCcw, Trash, TrendingDown } from "lucide-react";
import { formatPaise, productDisplayName } from "@aagaya/shared";
import type { WatchDTO } from "@/lib/contracts";
import { sizePhrase, variantLabel } from "@/lib/product";
import { cn, formatDate, timeAgo } from "@/lib/utils";
import { Price, ProductImage, StoreBadge } from "@/components/product-bits";
import { Badge, LiveDot } from "@/components/ui/bits";
import { AnchorButton, Button } from "@/components/ui/button";

function LastChecked({ at, now }: { at: string | null; now: number }) {
  if (!at) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      <LiveDot tone="mint" /> Checked {timeAgo(at, now)}
    </span>
  );
}

export function WatchCard({
  w,
  now,
  onPause,
  onResume,
  onRearm,
  onDelete,
}: {
  w: WatchDTO;
  now: number;
  onPause: (w: WatchDTO) => void;
  onResume: (w: WatchDTO) => void;
  onRearm: (w: WatchDTO) => void;
  onDelete: (w: WatchDTO) => void;
}) {
  const { product, variant } = w;
  const notified = w.status === "notified";
  const paused = w.status === "paused";
  const inStockNow = variant.inStock && variant.isActive;
  const price = variant.pricePaise ?? product.pricePaise;
  const name = productDisplayName(product.brand, product.title);
  const label = variantLabel(variant, product.colorLabel);
  // A price-target watch is only "on" while the price is at or under the target.
  const overTarget = w.maxPricePaise !== null && price !== null && price > w.maxPricePaise;
  const buyable = inStockNow && !overTarget;
  const alerted = w.notifiedAt ? ` · alerted ${timeAgo(w.notifiedAt, now)}` : "";
  const win = notified && buyable;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.16 } }}
      transition={{ type: "spring", stiffness: 380, damping: 32 }}
      className={cn(
        "relative flex flex-col rounded-2xl border p-4",
        win
          ? "border-ink bg-card shadow-e2"
          : paused
            ? "border-line bg-paper-2/40"
            : "border-line bg-card shadow-e1",
      )}
      aria-label={`${name}, ${sizePhrase(label)}, ${w.status}`}
    >
      <div className="flex gap-4">
        <Link href={`/p/${product.id}`} className="shrink-0 rounded-xl">
          <ProductImage
            src={product.imageUrl}
            alt={name}
            className={cn(
              "size-[84px] rounded-xl border border-line sm:size-24",
              (paused || (notified && !buyable)) && "opacity-60 grayscale-[40%]",
            )}
            imgClassName="object-contain bg-card"
          />
        </Link>
        <div className="min-w-0 flex-1">
          <StoreBadge store={product.store} size="xs" />
          <Link
            href={`/p/${product.id}`}
            className="mt-2 line-clamp-2 block text-[15px] leading-snug font-semibold tracking-[-0.01em] hover:underline hover:underline-offset-4"
          >
            {name}
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge tone={win ? "ink" : "neutral"} className="tabular-nums">
              {label}
            </Badge>
            <Price pricePaise={variant.pricePaise ?? product.pricePaise} mrpPaise={variant.mrpPaise ?? product.mrpPaise} size="sm" />
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
        {notified ? (
          // The alert was a moment in time; the card shows what the size is doing *now*.
          buyable ? (
            <span className="font-semibold text-ink">
              {w.maxPricePaise ? `Hit your price — in stock at ${price !== null ? formatPaise(price) : "your target"}` : "In stock right now"}
              <span className="font-normal text-muted">{alerted}</span>
            </span>
          ) : inStockNow ? (
            <span className="font-semibold text-hot-ink">
              Price went back up{price !== null ? ` to ${formatPaise(price)}` : ""}
              <span className="font-normal text-muted">{alerted}</span>
            </span>
          ) : (
            <span className="font-semibold text-hot-ink">
              Sold out again<span className="font-normal text-muted">{alerted}</span>
            </span>
          )
        ) : paused ? (
          <span>No alerts until you resume</span>
        ) : (
          <>
            {inStockNow ? (
              overTarget ? (
                <span className="font-semibold text-ink">In stock at {formatPaise(price!)} · waiting for a drop</span>
              ) : (
                <span className="font-semibold text-mint-ink">In stock right now — grab it</span>
              )
            ) : (
              <LastChecked at={product.lastCheckedAt} now={now} />
            )}
            <span>Since {formatDate(w.createdAt)}</span>
            {variant.restockCount > 0 ? <span>Restocked {variant.restockCount}× before</span> : null}
          </>
        )}
        {w.maxPricePaise ? (
          <span className="inline-flex items-center gap-1 font-semibold text-ink">
            <TrendingDown className="size-3.5" aria-hidden /> under {formatPaise(w.maxPricePaise)}
          </span>
        ) : null}
      </div>

      <div className="mt-auto flex items-center gap-2 pt-4">
        {buyable && !paused ? (
          <>
            <AnchorButton href={product.buyUrl} target="_blank" rel="noopener" variant="volt" size="sm" className="flex-1 sm:flex-none">
              Buy now <ArrowUpRight aria-hidden />
            </AnchorButton>
            {notified ? (
              <Button variant="outline" size="sm" onClick={() => onRearm(w)} className="flex-1 sm:flex-none">
                <RotateCcw aria-hidden /> Watch again
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => onPause(w)}>
                <Pause aria-hidden /> Pause
              </Button>
            )}
          </>
        ) : notified ? (
          <Button variant="primary" size="sm" onClick={() => onRearm(w)} className="flex-1 sm:flex-none">
            <RotateCcw aria-hidden /> Watch again
          </Button>
        ) : paused ? (
          <Button variant="primary" size="sm" onClick={() => onResume(w)}>
            <Play aria-hidden /> Resume
          </Button>
        ) : (
          <Button variant="outline" size="sm" onClick={() => onPause(w)}>
            <Pause aria-hidden /> Pause
          </Button>
        )}
        <button
          type="button"
          onClick={() => onDelete(w)}
          className="ml-auto -mr-1.5 grid size-11 place-items-center rounded-xl text-faint transition hover:bg-hot-soft hover:text-hot-ink"
          aria-label={`Stop watching ${name} in ${sizePhrase(label)}`}
          title="Remove"
        >
          <Trash className="size-[18px]" aria-hidden />
        </button>
      </div>
    </motion.article>
  );
}
