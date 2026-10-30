"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { ArrowUpRight, Pause, Play, RotateCcw, Trash, TrendingDown } from "lucide-react";
import { formatPaise, productDisplayName } from "@aagaya/shared";
import type { WatchDTO } from "@/lib/contracts";
import { sizePhrase } from "@/lib/product";
import { cn, formatDate, timeAgo } from "@/lib/utils";
import { Price, ProductImage, StoreBadge } from "@/components/product-bits";
import { LiveDot, Sticker } from "@/components/ui/bits";
import { AnchorButton, Button } from "@/components/ui/button";

function LastChecked({ at, now }: { at: string | null; now: number }) {
  if (!at) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      <LiveDot tone="mint" className="scale-75" /> Checked {timeAgo(at, now)}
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
  // A price-target watch is only "on" while the price is at or under the target.
  const overTarget = w.maxPricePaise !== null && price !== null && price > w.maxPricePaise;
  const buyable = inStockNow && !overTarget;
  const alerted = w.notifiedAt ? ` · alerted ${timeAgo(w.notifiedAt, now)}` : "";

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.18 } }}
      transition={{ type: "spring", stiffness: 380, damping: 32 }}
      className={cn(
        "relative rounded-3xl border-2 p-3.5 sm:p-4",
        notified ? "border-ink bg-card shadow-hard" : paused ? "border-ink/15 bg-paper" : "border-ink bg-card",
      )}
      aria-label={`${name}, ${sizePhrase(variant.sizeLabel)}, ${w.status}`}
    >
      {notified ? (
        <div className="absolute -top-3 right-4">
          {buyable ? <Sticker rotate={4}>Aa gaya! 🎉</Sticker> : <Sticker tone="paper" rotate={3}>Gaya… 😮‍💨</Sticker>}
        </div>
      ) : null}
      <div className="flex gap-3.5">
        <Link href={`/p/${product.id}`} className="shrink-0 rounded-2xl">
          <ProductImage
            src={product.imageUrl}
            alt={name}
            className={cn(
              "size-[88px] rounded-2xl border-2 border-ink sm:size-24",
              (paused || (notified && !buyable)) && "opacity-60 grayscale-[40%]",
            )}
            imgClassName="object-contain bg-card"
          />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <StoreBadge store={product.store} size="xs" />
          </div>
          <Link href={`/p/${product.id}`} className="mt-1.5 line-clamp-2 block leading-snug font-bold hover:underline hover:underline-offset-4">
            {name}
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className={cn(
                "rounded-lg border-2 px-2 py-0.5 text-sm font-bold",
                notified && buyable ? "border-ink bg-volt" : paused ? "border-ink/20 text-muted" : "border-dashed border-ink/50",
              )}
            >
              {variant.sizeLabel}
            </span>
            <Price pricePaise={variant.pricePaise ?? product.pricePaise} mrpPaise={variant.mrpPaise ?? product.mrpPaise} size="sm" />
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        {notified ? (
          // The alert was a moment in time; the card shows what the size is doing *now*.
          buyable ? (
            <span className="font-semibold text-ink">
              {w.maxPricePaise ? `Hit your price — in stock at ${price !== null ? formatPaise(price) : "your target"}` : "In stock right now"}
              {alerted}
            </span>
          ) : inStockNow ? (
            <span className="font-semibold text-hot-ink">
              Price went back up{price !== null ? ` to ${formatPaise(price)}` : ""}
              {alerted}
            </span>
          ) : (
            <span className="font-semibold text-hot-ink">Sold out again{alerted}</span>
          )
        ) : paused ? (
          <span>Paused · no alerts until you resume</span>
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
          <span className="inline-flex items-center gap-1 rounded-md bg-paper-2 px-1.5 py-0.5 font-semibold text-ink">
            <TrendingDown className="size-3" aria-hidden /> under {formatPaise(w.maxPricePaise)}
          </span>
        ) : null}
      </div>

      <div className="mt-3.5 flex items-center gap-2">
        {buyable && !paused ? (
          <>
            <AnchorButton href={product.buyUrl} target="_blank" rel="noopener" variant="volt" size="sm" className="flex-1 sm:flex-none">
              Buy now <ArrowUpRight className="size-4" aria-hidden />
            </AnchorButton>
            {notified ? (
              <Button variant="outline" size="sm" onClick={() => onRearm(w)} className="flex-1 sm:flex-none">
                <RotateCcw className="size-4" aria-hidden /> Watch again
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => onPause(w)} className="border-2 border-ink/15">
                <Pause className="size-4" aria-hidden /> Pause
              </Button>
            )}
          </>
        ) : notified ? (
          <Button variant="volt" size="sm" onClick={() => onRearm(w)} className="flex-1 sm:flex-none">
            <RotateCcw className="size-4" aria-hidden /> Watch again
          </Button>
        ) : paused ? (
          <Button variant="primary" size="sm" onClick={() => onResume(w)}>
            <Play className="size-4" aria-hidden /> Resume
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => onPause(w)} className="border-2 border-ink/15">
            <Pause className="size-4" aria-hidden /> Pause
          </Button>
        )}
        <button
          type="button"
          onClick={() => onDelete(w)}
          className="ml-auto -mr-1 grid size-11 place-items-center rounded-xl text-muted transition hover:bg-hot-soft hover:text-hot-ink"
          aria-label={`Stop watching ${name} in ${sizePhrase(variant.sizeLabel)}`}
          title="Remove"
        >
          <Trash className="size-[18px]" aria-hidden />
        </button>
      </div>
    </motion.article>
  );
}
