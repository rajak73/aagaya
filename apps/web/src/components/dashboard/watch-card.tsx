"use client";

import Link from "next/link";
import { motion } from "motion/react";
import useSWR from "swr";
import { ArrowUpRight, Pause, Play, RotateCcw, Trash, TrendingDown } from "lucide-react";
import { formatPaise } from "@aagaya/shared";
import { keys } from "@/lib/api";
import type { ProductPageDTO, WatchDTO } from "@/lib/contracts";
import { cn, formatDate, timeAgo } from "@/lib/utils";
import { Price, ProductImage, StoreBadge } from "@/components/product-bits";
import { LiveDot, Sticker } from "@/components/ui/bits";
import { AnchorButton, Button } from "@/components/ui/button";

/** Last-checked time isn't on WatchDTO, so active cards read it from the product page (deduped by SWR). */
function LastChecked({ productId, now }: { productId: number; now: number }) {
  const { data } = useSWR<ProductPageDTO>(keys.product(productId), { refreshInterval: 60_000, revalidateOnFocus: false });
  const at = data?.product.lastCheckedAt;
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
      aria-label={`${product.title}, size ${variant.sizeLabel}, ${w.status}`}
    >
      {notified ? (
        <div className="absolute -top-3 right-4">
          <Sticker rotate={4}>Aa gaya! 🎉</Sticker>
        </div>
      ) : null}
      <div className="flex gap-3.5">
        <Link href={`/p/${product.id}`} className="shrink-0 rounded-2xl">
          <ProductImage
            src={product.imageUrl}
            alt={product.title}
            className={cn("size-[88px] rounded-2xl border-2 border-ink sm:size-24", paused && "opacity-60 grayscale-[40%]")}
            imgClassName="object-contain bg-card"
          />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <StoreBadge store={product.store} size="xs" />
          </div>
          <Link href={`/p/${product.id}`} className="mt-1.5 line-clamp-2 block leading-snug font-bold hover:underline hover:underline-offset-4">
            {product.title}
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className={cn(
                "rounded-lg border-2 px-2 py-0.5 text-sm font-bold",
                notified ? "border-ink bg-volt" : paused ? "border-ink/20 text-muted" : "border-dashed border-ink/50",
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
          <span className="font-semibold text-ink">
            Back in stock{w.notifiedAt ? ` · alerted ${timeAgo(w.notifiedAt, now)}` : ""}
          </span>
        ) : paused ? (
          <span>Paused · no alerts until you resume</span>
        ) : (
          <>
            {inStockNow ? (
              <span className="font-semibold text-mint-ink">In stock right now — alert on its way</span>
            ) : (
              <LastChecked productId={product.id} now={now} />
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
        {notified ? (
          <>
            <AnchorButton href={product.buyUrl} target="_blank" rel="noopener" variant="volt" size="sm" className="flex-1 sm:flex-none">
              Buy now <ArrowUpRight className="size-4" aria-hidden />
            </AnchorButton>
            <Button variant="outline" size="sm" onClick={() => onRearm(w)} className="flex-1 sm:flex-none">
              <RotateCcw className="size-4" aria-hidden /> Watch again
            </Button>
          </>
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
          className="ml-auto grid size-9 place-items-center rounded-xl text-muted transition hover:bg-hot-soft hover:text-hot-ink"
          aria-label={`Stop watching ${product.title} in ${variant.sizeLabel}`}
          title="Remove"
        >
          <Trash className="size-[18px]" aria-hidden />
        </button>
      </div>
    </motion.article>
  );
}
