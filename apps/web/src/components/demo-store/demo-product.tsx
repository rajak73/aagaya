"use client";

import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { ArrowUpRight, Heart, IndianRupee, ShoppingBag, Truck, Wrench } from "lucide-react";
import { discountPercent, formatPaise } from "@aagaya/shared";
import { api, keys } from "@/lib/api";
import type { DemoProductDTO, DemoSizeDTO } from "@/lib/contracts";
import { useDevTools } from "@/lib/app-config";
import { cn, trackHref } from "@/lib/utils";
import { LogoMark } from "@/components/brand/logo";
import { Switch } from "@/components/ui/switch";

function AdminPanel({ product, onChange }: { product: DemoProductDTO; onChange: (p: DemoProductDTO) => void }) {
  const isDev = useDevTools();
  const [busy, setBusy] = useState<string | null>(null);
  const [price, setPrice] = useState<string | null>(null);
  const priceValue = price ?? String(Math.round(product.pricePaise / 100));

  const patchSizes = async (label: string, inStock: boolean) => {
    const sizes: DemoSizeDTO[] = product.sizes.map((s) =>
      s.label === label ? { ...s, inStock, qty: inStock ? Math.max(s.qty, 3) : 0 } : s,
    );
    const optimistic = { ...product, sizes };
    onChange(optimistic);
    setBusy(label);
    try {
      const updated = await api.updateDemoProduct(product.id, { sizes: sizes.map(({ label, inStock, qty }) => ({ label, inStock, qty })) });
      onChange(updated);
      toast(inStock ? `${label} restocked! AaGaya is checking now 👀` : `${label} marked sold out`, {
        description: inStock ? "Anyone watching this size gets pinged within seconds." : undefined,
        action: isDev && inStock ? { label: "Outbox", onClick: () => window.open("/dev/outbox", "_blank") } : undefined,
      });
    } catch {
      onChange(product);
      toast.error("Couldn't update stock. Try again?");
    } finally {
      setBusy(null);
    }
  };

  const patchPrice = async (rupees: number) => {
    if (!Number.isFinite(rupees) || rupees <= 0) {
      toast.error("Enter a valid price");
      return;
    }
    setBusy("price");
    try {
      const updated = await api.updateDemoProduct(product.id, { pricePaise: Math.round(rupees * 100) });
      onChange(updated);
      setPrice(null);
      const dropped = updated.pricePaise < product.pricePaise;
      toast(dropped ? `Price dropped to ${formatPaise(updated.pricePaise)} 📉` : `Price set to ${formatPaise(updated.pricePaise)}`, {
        description: dropped ? "Watchers with a price target above this get an alert." : undefined,
      });
    } catch {
      toast.error("Couldn't update the price. Try again?");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-labelledby="admin-title"
      className="mt-12 overflow-hidden rounded-2xl border-2 border-dashed border-black/30 bg-[#fafaf7]"
    >
      <div className="bg-stripes flex items-center gap-2.5 border-b-2 border-dashed border-black/20 px-4 py-3 sm:px-5">
        <Wrench className="size-4" aria-hidden />
        <h2 id="admin-title" className="font-mono text-xs font-medium tracking-[0.16em] uppercase">
          Store admin · demo only
        </h2>
        <span className="ml-auto hidden rounded bg-black px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-volt uppercase sm:inline">not part of the shop</span>
      </div>
      <div className="p-4 sm:p-5">
        <p className="text-sm text-black/65">
          Pretend you run this shop. Toggle a size you&apos;re watching back in stock, then watch the alert land
          {isDev ? (
            <>
              {" "}in{" "}
              <Link href="/dev/outbox" target="_blank" className="font-semibold text-black underline underline-offset-4">
                /dev/outbox
              </Link>
            </>
          ) : null}
          . Each change triggers an immediate AaGaya check.
        </p>

        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {product.sizes.map((s) => (
            <li key={s.label} className="flex items-center justify-between gap-3 rounded-xl border border-black/10 bg-white px-3.5 py-2.5">
              <div>
                <p className="font-bold">{s.label}</p>
                <p className={cn("text-xs font-semibold", s.inStock ? "text-[#15803d]" : "text-black/45")}>
                  {s.inStock ? `In stock · ${s.qty} left` : "Sold out"}
                </p>
              </div>
              <Switch
                label={`${s.label} in stock`}
                checked={s.inStock}
                disabled={busy === s.label}
                onChange={(v) => void patchSizes(s.label, v)}
              />
            </li>
          ))}
        </ul>

        <form
          className="mt-5 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void patchPrice(Number(priceValue));
          }}
        >
          <div className="min-w-40 flex-1">
            <label htmlFor="demo-price" className="text-sm font-semibold">
              Price (MRP {formatPaise(product.mrpPaise)})
            </label>
            <div className="mt-1.5 flex h-11 items-center rounded-xl border border-black/20 bg-white focus-within:border-black">
              <IndianRupee className="ml-3 size-4 text-black/50" aria-hidden />
              <input
                id="demo-price"
                type="number"
                inputMode="numeric"
                min={1}
                value={priceValue}
                onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ""))}
                className="h-full min-w-0 flex-1 bg-transparent px-2 font-bold tabular-nums outline-none focus:outline-none"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy === "price" || price === null}
            className="h-11 rounded-xl bg-black px-4 text-sm font-bold text-white transition hover:bg-black/85 disabled:bg-[#e8e8e8] disabled:text-[#5f5f5f]"
          >
            Update price
          </button>
          <button
            type="button"
            disabled={busy === "price"}
            onClick={() => void patchPrice(Math.round((product.pricePaise * 0.85) / 100))}
            className="h-11 rounded-xl border border-black/20 bg-white px-4 text-sm font-bold transition hover:border-black disabled:opacity-40"
          >
            Drop 15%
          </button>
        </form>
      </div>
    </section>
  );
}

export function DemoProduct({ initial }: { initial: DemoProductDTO }) {
  const { data, mutate } = useSWR<DemoProductDTO>(keys.demoProduct(initial.id), {
    fallbackData: initial,
    refreshInterval: 5000,
  });
  const product = data ?? initial;
  const [size, setSize] = useState<string | null>(null);
  const off = discountPercent(product.pricePaise, product.mrpPaise);
  const soldOut = product.sizes.filter((s) => !s.inStock);
  const allOut = soldOut.length === product.sizes.length;

  return (
    <div className="mx-auto max-w-6xl px-4 pt-5 pb-16 sm:px-6 sm:pt-8">
      <nav aria-label="Breadcrumb" className="-my-2 text-sm text-black/50">
        <ol className="flex min-w-0 items-center gap-1.5">
          <li>
            <Link href="/demo-store" className="inline-flex min-h-11 items-center hover:text-black">
              Home
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link href="/demo-store#shop" className="inline-flex min-h-11 items-center whitespace-nowrap hover:text-black">
              {product.brand}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li className="min-w-0 truncate text-black/80" aria-current="page">
            {product.title}
          </li>
        </ol>
      </nav>

      <div className="mt-5 grid gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
        <div className="self-start overflow-hidden rounded-2xl bg-[#f4f4f4] lg:sticky lg:top-24">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={product.imageUrl} alt={product.title} className="aspect-square w-full object-cover" />
        </div>

        <div>
          <h1 className="text-2xl font-black tracking-tight sm:text-[28px]">{product.brand}</h1>
          <p className="mt-1 text-lg text-black/60">{product.title}</p>
          {product.colorLabel ? <p className="mt-1 text-sm text-black/50">Colour: {product.colorLabel}</p> : null}

          <div className="mt-5 border-t border-black/10 pt-5">
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-2xl font-black">{formatPaise(product.pricePaise)}</span>
              {off ? (
                <>
                  <span className="text-black/45">
                    MRP <span className="line-through">{formatPaise(product.mrpPaise)}</span>
                  </span>
                  <span className="font-bold text-[#c2410c]">({off}% OFF)</span>
                </>
              ) : null}
            </p>
            <p className="mt-1 text-xs font-semibold text-[#15803d]">inclusive of all taxes</p>
          </div>

          <div className="mt-7">
            <div className="flex items-center justify-between">
              <p className="text-sm font-black tracking-wide uppercase">Select size</p>
              <p className="text-xs font-semibold text-[#e0245a]">Size chart</p>
            </div>
            <ul className="mt-3 flex flex-wrap gap-2.5">
              {product.sizes.map((s) => (
                <li key={s.label}>
                  <button
                    type="button"
                    disabled={!s.inStock}
                    onClick={() => setSize(s.label)}
                    aria-pressed={size === s.label}
                    className={cn(
                      "relative h-12 min-w-14 overflow-hidden rounded-full border px-4 text-sm font-bold transition",
                      !s.inStock
                        ? "cursor-not-allowed border-black/10 text-black/30"
                        : size === s.label
                          ? "border-[#e0245a] text-[#e0245a]"
                          : "border-black/25 hover:border-black",
                    )}
                  >
                    {s.label}
                    {!s.inStock ? (
                      <span aria-hidden className="absolute inset-0 m-auto h-px w-[130%] -translate-x-[12%] -rotate-[24deg] bg-black/15" />
                    ) : null}
                    {s.inStock && s.qty > 0 && s.qty <= 2 ? (
                      <span className="absolute inset-x-0 -bottom-0 text-[9px] font-bold text-[#c2410c]">{s.qty} left</span>
                    ) : null}
                    <span className="sr-only">{s.inStock ? "" : " (sold out)"}</span>
                  </button>
                </li>
              ))}
            </ul>
            {soldOut.length ? (
              <p className="mt-3 text-sm text-black/55">
                {allOut ? "Every size is sold out." : `${soldOut.map((s) => s.label).join(", ")} sold out.`} Want it when it&apos;s back?
              </p>
            ) : null}
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-[1fr_auto]">
            <button
              type="button"
              disabled={allOut}
              onClick={() =>
                toast(size ? `${size} added… just kidding 😄` : "Select a size first", {
                  description: "This is a demo store — nothing's for sale. Try tracking a sold-out size with AaGaya instead.",
                })
              }
              className="inline-flex h-14 items-center justify-center gap-2 rounded-xl bg-[#e0245a] px-6 font-black tracking-wide text-white uppercase transition hover:brightness-95 disabled:bg-black/20"
            >
              <ShoppingBag className="size-5" aria-hidden /> {allOut ? "Sold out" : "Add to bag"}
            </button>
            <button
              type="button"
              onClick={() => toast("Wishlisted (pretend) 💖")}
              className="inline-flex h-14 items-center justify-center gap-2 rounded-xl border border-black/20 px-6 font-black tracking-wide uppercase transition hover:border-black"
            >
              <Heart className="size-5" aria-hidden /> Wishlist
            </button>
          </div>

          {/* The AaGaya hook — styled as the AaGaya brand, not the shop */}
          <Link
            href={trackHref(product.url)}
            className="group mt-4 flex items-center gap-3.5 rounded-2xl border-2 border-ink bg-volt p-3.5 pr-4 shadow-key transition-[transform,box-shadow,background-color] duration-150 hover:bg-volt-2 active:translate-y-[3px] active:shadow-none"
          >
            <LogoMark className="size-10 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">Track this on AaGaya</span>
              <span className="block text-[13px] text-ink/70">
                {soldOut.length ? "Get a WhatsApp ping when your size is back" : "Get an alert if the price drops"}
              </span>
            </span>
            <ArrowUpRight className="size-5 shrink-0 text-ink transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden />
          </Link>

          <ul className="mt-6 space-y-2 border-t border-black/10 pt-5 text-sm text-black/60">
            <li className="flex items-center gap-2">
              <Truck className="size-4" aria-hidden /> Free delivery on orders above ₹999 (pretend)
            </li>
            <li>Easy 14-day returns · Cash on delivery available (also pretend)</li>
          </ul>
        </div>
      </div>

      <AdminPanel product={product} onChange={(p) => void mutate(p, { revalidate: false })} />
    </div>
  );
}
