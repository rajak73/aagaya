"use client";

import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { ArrowUpRight, BellRing, Flame, Share2, Users } from "lucide-react";
import { keys } from "@/lib/api";
import type { ProductPageDTO } from "@/lib/contracts";
import { useNow } from "@/lib/hooks";
import { productDisplayName } from "@aagaya/shared";
import { eventGroupCopy, groupEvents, isSoldOut, restockInsightLine } from "@/lib/product";
import { cn, formatDateTime, plural, timeAgo, trackHref } from "@/lib/utils";
import { Price, ProductImage, StoreBadge } from "@/components/product-bits";
import { LiveDot, Sticker } from "@/components/ui/bits";
import { AnchorButton, Button, LinkButton } from "@/components/ui/button";

function ShareButton({ title }: { title: string }) {
  const share = async () => {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title, text: `Waiting for ${title} to restock? Get an alert on AaGaya`, url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied — send it to the group chat 📲");
    } catch {
      toast.error("Couldn't copy the link. Copy it from the address bar instead.");
    }
  };
  return (
    <Button variant="outline" size="lg" onClick={() => void share()}>
      <Share2 className="size-5" aria-hidden /> Share
    </Button>
  );
}

const TONE_DOT: Record<string, string> = {
  volt: "bg-volt",
  ink: "bg-ink",
  mint: "bg-mint",
  hot: "bg-hot",
  muted: "bg-paper-2",
};

export function LiveProduct({ initial }: { initial: ProductPageDTO }) {
  const now = useNow();
  const { data } = useSWR<ProductPageDTO>(keys.product(initial.product.id), {
    fallbackData: initial,
    refreshInterval: 30_000,
  });
  const { product, history, restockInsight } = data ?? initial;
  const soldOut = product.variants.filter(isSoldOut);
  const inStock = product.variants.filter((v) => !isSoldOut(v));
  const watchHref = trackHref(product.url);
  const name = productDisplayName(product.brand, product.title);
  const variantOrder = new Map(product.variants.map((v, i) => [v.id, i]));
  const groups = groupEvents(history, variantOrder);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-12">
      <div className="grid gap-8 lg:grid-cols-[1fr_1.05fr] lg:gap-14">
        {/* image */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="relative">
            <ProductImage
              src={product.imageUrl}
              alt={product.title}
              eager
              className="aspect-square rounded-[32px] border-2 border-ink shadow-hard-lg"
              imgClassName="object-contain bg-card"
            />
            <div className="absolute top-4 left-4">
              <StoreBadge store={product.store} />
            </div>
            {soldOut.length > 0 ? (
              <div className="absolute right-4 bottom-4">
                <Sticker tone="hot" rotate={4}>
                  {soldOut.length === product.variants.length ? "Sold out" : `${soldOut.length} sizes sold out`}
                </Sticker>
              </div>
            ) : null}
          </div>
        </div>

        <div>
          {product.brand ? <p className="font-mono text-xs font-medium tracking-[0.16em] text-muted uppercase">{product.brand}</p> : null}
          <h1 className="mt-2 text-[30px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">{product.title}</h1>
          {product.colorLabel ? <p className="mt-1.5 text-muted">{product.colorLabel}</p> : null}
          <Price pricePaise={product.pricePaise} mrpPaise={product.mrpPaise} size="lg" className="mt-4" />

          <div className="mt-6 flex items-center gap-4 rounded-2xl border-2 border-ink bg-ink p-4 text-paper" data-surface="dark">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-volt text-ink">
              <Users className="size-6" aria-hidden />
            </span>
            <div>
              <p className="display text-3xl leading-none text-volt">
                {product.watcherCount > 0 ? plural(product.watcherCount, "person", "people") : "Be the first"}
              </p>
              <p className="mt-1 text-sm text-paper/70">
                {product.watcherCount > 0 ? "waiting for a size to come back" : "to get pinged when this restocks"}
              </p>
            </div>
          </div>

          {/* live sizes */}
          <section className="mt-8" aria-labelledby="live-sizes">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="live-sizes" className="display text-[34px]">
                Live sizes
              </h2>
              <p className="flex items-center gap-1.5 text-xs text-muted">
                <LiveDot tone="mint" className="scale-75" />
                {product.lastCheckedAt ? `checked ${timeAgo(product.lastCheckedAt, now)}` : "live"}
              </p>
            </div>
            <ul className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
              {product.variants.map((v) => {
                const out = isSoldOut(v);
                const inner = (
                  <>
                    <span className={cn("text-[17px] font-bold", out && "text-ink/60")}>{v.sizeLabel}</span>
                    <span className={cn("mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold", out ? (v.watcherCount ? "text-hot-ink" : "text-muted") : "text-mint-ink")}>
                      {out ? (
                        v.watcherCount ? (
                          <>
                            <Flame className="size-3" aria-hidden /> {v.watcherCount} waiting
                          </>
                        ) : (
                          "Sold out · watch"
                        )
                      ) : (
                        <>
                          <span className="size-1.5 rounded-full bg-mint" aria-hidden /> In stock
                        </>
                      )}
                    </span>
                  </>
                );
                const cls = "flex min-h-[64px] flex-col items-center justify-center rounded-2xl border-2 px-2 text-center transition";
                return (
                  <li key={v.id}>
                    {out ? (
                      <Link
                        href={trackHref(product.url, [v.sizeLabel])}
                        className={cn(cls, "border-dashed border-ink/35 bg-paper hover:border-solid hover:border-ink hover:bg-volt-soft")}
                        aria-label={`Watch ${v.sizeLabel}`}
                      >
                        {inner}
                      </Link>
                    ) : (
                      <div className={cn(cls, "border-mint/40 bg-mint-soft/50")}>{inner}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:flex">
            <LinkButton href={watchHref} variant="volt" size="lg" className={cn("sm:flex-1", inStock.length > 0 ? "col-span-2" : "col-span-1")}>
              <BellRing className="size-5" aria-hidden /> {soldOut.length ? "Watch my size" : "Set a price alert"}
            </LinkButton>
            {inStock.length > 0 ? (
              <AnchorButton href={product.buyUrl} target="_blank" rel="noopener" variant="outline" size="lg">
                Buy <ArrowUpRight className="size-5" aria-hidden />
              </AnchorButton>
            ) : null}
            <ShareButton title={name} />
          </div>

          {/* insight */}
          <section className="mt-10 grid grid-cols-3 gap-3" aria-label="Restock insight">
            <div className="col-span-2 rounded-2xl border-2 border-ink bg-volt p-4">
              <p className="font-mono text-[11px] tracking-[0.16em] uppercase">Restock radar</p>
              <p className="display mt-2 text-[26px] leading-[0.95] sm:text-[30px]">
                {restockInsightLine(restockInsight.avgDaysBetweenRestocks, restockInsight.totalRestocks)}
              </p>
              <p className="mt-2 text-sm text-ink/75">
                {restockInsight.lastRestockAt ? `Last restock ${timeAgo(restockInsight.lastRestockAt, now)}.` : "We'll log every restock here."}
              </p>
            </div>
            <div className="rounded-2xl border-2 border-ink bg-card p-4">
              <p className="font-mono text-[11px] tracking-[0.16em] text-muted uppercase">Restocks</p>
              <p className="display mt-2 text-5xl">{restockInsight.totalRestocks}</p>
            </div>
          </section>

          {/* history */}
          <section className="mt-10" aria-labelledby="history">
            <h2 id="history" className="display text-[34px]">
              History
            </h2>
            {groups.length === 0 ? (
              <p className="mt-3 rounded-2xl border-2 border-dashed border-ink/25 p-5 text-sm text-muted">
                Nothing yet — we only just started watching this one. Restocks, sell-outs and price changes will show up here.
              </p>
            ) : (
              <ol className="relative mt-5 space-y-5 border-l-2 border-ink/15 pl-6">
                {groups.map((g) => {
                  const c = eventGroupCopy(g, product.variants.length);
                  return (
                    <li key={g.key} className="relative">
                      <span
                        className={cn(
                          "absolute top-1 -left-[33px] size-4 rounded-full border-2 border-ink",
                          TONE_DOT[c.tone],
                          g.type === "restock" && "ring-4 ring-volt/40",
                        )}
                        aria-hidden
                      />
                      <p className={cn("font-semibold", g.type === "restock" && "font-bold")}>
                        {c.title}
                        {c.detail ? <span className="font-medium text-muted"> · {c.detail}</span> : null}
                      </p>
                      <p className="text-xs text-muted">
                        <time dateTime={g.createdAt} title={formatDateTime(g.createdAt)}>
                          {timeAgo(g.createdAt, now)} · {formatDateTime(g.createdAt)}
                        </time>
                      </p>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
