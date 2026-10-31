"use client";

import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { ArrowUpRight, BellRing, Clock, Flame, Radar, Share2, Users } from "lucide-react";
import { keys } from "@/lib/api";
import type { ProductPageDTO } from "@/lib/contracts";
import { useNow } from "@/lib/hooks";
import { productDisplayName } from "@aagaya/shared";
import { eventGroupCopy, groupEvents, isSoldOut, restockGapLabel, restockInsightLine } from "@/lib/product";
import { cn, formatDateTime, plural, timeAgo, trackHref } from "@/lib/utils";
import { Price, ProductImage, StoreBadge } from "@/components/product-bits";
import { LiveDot } from "@/components/ui/bits";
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
    <Button variant="outline" size="lg" onClick={() => void share()} className="flex-1 sm:flex-none">
      <Share2 aria-hidden /> Share
    </Button>
  );
}

/** History dots: each ≥3:1 on paper. Mint (darker than the fill mint) = back / new, warm grey = gone, ink = price. */
const TONE_DOT: Record<string, string> = {
  ink: "bg-ink",
  mint: "bg-[#12955a]",
  muted: "bg-[#7f7866]",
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

  const lastRestock = restockInsight.lastRestockAt ? timeAgo(restockInsight.lastRestockAt, now) : null;
  const gap = restockGapLabel(restockInsight.avgDaysBetweenRestocks);

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6 sm:px-6 sm:py-12 lg:px-8">
      <div className="grid gap-8 lg:grid-cols-[1fr_1.05fr] lg:gap-14">
        {/* image */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          {/* Below lg the image would fill a 720px tablet column and push the sizes off-screen. */}
          <div className="relative mx-auto w-full max-w-[440px] lg:max-w-none">
            <ProductImage
              src={product.imageUrl}
              alt={product.title}
              eager
              className="aspect-square rounded-2xl border border-line shadow-e1"
              imgClassName="object-contain bg-card"
            />
            <div className="absolute top-3 left-3 sm:top-4 sm:left-4">
              <StoreBadge store={product.store} />
            </div>
          </div>
        </div>

        <div>
          {product.brand ? <p className="eyebrow">{product.brand}</p> : null}
          <h1 className="mt-2 text-[28px] leading-[1.15] font-bold tracking-[-0.025em] sm:text-[40px] sm:leading-[1.1]">{product.title}</h1>
          {product.colorLabel ? <p className="mt-1.5 text-[15px] text-muted">{product.colorLabel}</p> : null}
          <Price pricePaise={product.pricePaise} mrpPaise={product.mrpPaise} size="lg" className="mt-4" />

          <p className="mt-5 flex items-center gap-3 text-sm text-muted">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-paper-2 text-ink" aria-hidden>
              <Users className="size-4" />
            </span>
            <span>
              {product.watcherCount > 0 ? (
                <>
                  <b className="font-semibold text-ink">{plural(product.watcherCount, "person", "people")}</b> waiting for a size to come back
                </>
              ) : (
                "Be the first to get pinged when this restocks"
              )}
            </span>
          </p>

          {/* live sizes */}
          <section className="mt-8" aria-labelledby="live-sizes">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="live-sizes" className="text-lg font-semibold tracking-[-0.015em]">
                Live sizes
                {soldOut.length > 0 ? (
                  <span className="ml-2 text-sm font-normal text-muted">
                    {soldOut.length === product.variants.length ? "all sold out" : `${soldOut.length} sold out`}
                  </span>
                ) : null}
              </h2>
              <p className="flex items-center gap-1.5 text-xs text-muted">
                <LiveDot tone="mint" pulse />
                {product.lastCheckedAt ? `Checked ${timeAgo(product.lastCheckedAt, now)}` : "Live"}
              </p>
            </div>
            <ul className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {product.variants.map((v) => {
                const out = isSoldOut(v);
                const inner = (
                  <>
                    <span className={cn("text-base font-semibold tracking-[-0.01em]", out && "text-ink/70")}>{v.sizeLabel}</span>
                    <span
                      className={cn(
                        "mt-1 inline-flex items-center gap-1 text-xs font-medium",
                        out ? (v.watcherCount ? "text-hot-ink" : "text-muted") : "text-mint-ink",
                      )}
                    >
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
                const cls = "flex min-h-16 flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition-colors";
                return (
                  <li key={v.id}>
                    {out ? (
                      <Link
                        href={trackHref(product.url, [v.sizeLabel])}
                        className={cn(cls, "border-dashed border-ink/30 bg-paper hover:border-solid hover:border-ink/50 hover:bg-card")}
                        aria-label={`Watch ${v.sizeLabel}`}
                      >
                        {inner}
                      </Link>
                    ) : (
                      <div className={cn(cls, "border-mint/30 bg-mint-soft/60")}>{inner}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="mt-6 flex flex-wrap gap-2.5">
            <LinkButton href={watchHref} variant="volt" size="lg" className="min-w-full flex-1 sm:min-w-0">
              <BellRing aria-hidden /> {soldOut.length ? "Watch my size" : "Set a price alert"}
            </LinkButton>
            {inStock.length > 0 ? (
              <AnchorButton href={product.buyUrl} target="_blank" rel="noopener" variant="outline" size="lg" className="flex-1 sm:flex-none">
                Buy <ArrowUpRight aria-hidden />
              </AnchorButton>
            ) : null}
            <ShareButton title={name} />
          </div>

          {/* insight: a calm stat row, not a banner. Until there's a restock it's one quiet line. */}
          {restockInsight.totalRestocks === 0 ? (
            <section className="surface mt-10 flex items-start gap-3 rounded-2xl p-5" aria-labelledby="radar-title">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-paper-2 text-ink" aria-hidden>
                <Radar className="size-[18px]" />
              </span>
              <div>
                <h2 id="radar-title" className="text-[15px] font-semibold">
                  Restock radar is on
                </h2>
                <p className="mt-0.5 text-sm text-muted">No restocks spotted yet. Every one we catch gets logged here, with how often it comes back.</p>
              </div>
            </section>
          ) : (
            <section className="surface mt-10 rounded-2xl" aria-labelledby="radar-title">
              <div className="px-5 pt-5">
                <h2 id="radar-title" className="eyebrow">
                  Restock radar
                </h2>
                <p className="mt-1.5 text-[15px] font-semibold">
                  {restockInsightLine(restockInsight.avgDaysBetweenRestocks, restockInsight.totalRestocks)}
                </p>
              </div>
              <dl className="mt-4 grid grid-cols-3 divide-x divide-line border-t border-line">
                <div className="min-w-0 px-4 py-4 sm:px-5">
                  <dt className="text-xs text-muted">Restocks</dt>
                  <dd className="mt-1 text-[15px] leading-5 font-semibold tabular-nums sm:text-xl sm:leading-7">{restockInsight.totalRestocks}</dd>
                </div>
                <div className="min-w-0 px-4 py-4 sm:px-5">
                  <dt className="text-xs text-muted">Last restock</dt>
                  <dd className={cn("mt-1 text-[15px] leading-5 font-semibold text-balance sm:text-xl sm:leading-7", !lastRestock && "text-faint")}>
                    {lastRestock ?? "—"}
                  </dd>
                </div>
                <div className="min-w-0 px-4 py-4 sm:px-5">
                  <dt className="text-xs text-muted">Typical gap</dt>
                  <dd className={cn("mt-1 text-[15px] leading-5 font-semibold text-balance sm:text-xl sm:leading-7", gap === null && "text-faint")}>
                    {gap ?? "—"}
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {/* history */}
          <section className="mt-10" aria-labelledby="history">
            <h2 id="history" className="text-lg font-semibold tracking-[-0.015em]">
              History
            </h2>
            {groups.length === 0 ? (
              <p className="mt-3 flex gap-2.5 text-sm text-muted">
                <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
                Nothing yet — we only just started watching this one. Restocks, sell-outs and price changes will show up here.
              </p>
            ) : (
              <ol className="relative mt-5 space-y-5 border-l border-line pl-6">
                {groups.map((g) => {
                  const c = eventGroupCopy(g, product.variants.length);
                  return (
                    <li key={g.key} className="relative">
                      <span
                        className={cn(
                          "absolute top-1.5 -left-[29px] size-2.5 rounded-full ring-4 ring-paper",
                          TONE_DOT[c.tone],
                        )}
                        aria-hidden
                      />
                      <p className={cn("text-[15px] font-medium", g.type === "restock" && "font-semibold")}>
                        {c.title}
                        {c.detail ? <span className="font-normal text-muted"> · {c.detail}</span> : null}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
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
