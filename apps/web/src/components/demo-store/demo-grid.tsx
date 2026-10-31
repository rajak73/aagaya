"use client";

import Link from "next/link";
import useSWR from "swr";
import { discountPercent, formatPaise } from "@aagaya/shared";
import { keys } from "@/lib/api";
import type { DemoProductDTO } from "@/lib/contracts";
import { cn } from "@/lib/utils";

export function stockLine(p: DemoProductDTO): { text: string; tone: "out" | "low" | "ok" } {
  const inStock = p.sizes.filter((s) => s.inStock);
  if (inStock.length === 0) return { text: "Sold out", tone: "out" };
  if (inStock.length <= 2) return { text: `Only ${inStock.map((s) => s.label).join(", ")} left`, tone: "low" };
  return { text: `${inStock.length} of ${p.sizes.length} sizes in stock`, tone: "ok" };
}

export function DemoGrid({ initial }: { initial: DemoProductDTO[] }) {
  const { data, error } = useSWR<{ products: DemoProductDTO[] }>(keys.demoProducts, {
    fallbackData: { products: initial },
    refreshInterval: 5000,
  });
  const products = data?.products ?? initial;

  if (products.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-black/20 p-10 text-center">
        <p className="text-lg font-bold">The shelves are empty</p>
        <p className="mt-1 text-sm text-black/55">
          {error ? "Couldn't load products right now — try refreshing." : "Run the database seed (pnpm db:seed) to stock the demo store."}
        </p>
      </div>
    );
  }

  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 lg:grid-cols-3">
      {products.map((p) => {
        const off = discountPercent(p.pricePaise, p.mrpPaise);
        const stock = stockLine(p);
        return (
          <li key={p.id}>
            <Link href={`/demo-store/p/${p.id}`} className="group block rounded-xl">
              <div className="relative overflow-hidden rounded-xl bg-[#f4f4f4]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.imageUrl}
                  alt={p.title}
                  loading="lazy"
                  className={cn(
                    "aspect-[4/5] w-full object-cover transition duration-300 group-hover:scale-[1.03]",
                    stock.tone === "out" && "opacity-75 grayscale-[35%]",
                  )}
                />
                {stock.tone === "out" ? (
                  <span className="absolute top-2.5 left-2.5 rounded bg-black px-2 py-1 text-[11px] font-bold tracking-wide text-white uppercase">
                    Sold out
                  </span>
                ) : off ? (
                  <span className="absolute top-2.5 left-2.5 rounded bg-[#e0245a] px-2 py-1 text-[11px] font-bold tracking-wide text-white uppercase">
                    {off}% off
                  </span>
                ) : null}
              </div>
              <div className="mt-3 px-0.5">
                <p className="text-[15px] font-bold">{p.brand}</p>
                <p className="truncate text-sm text-black/60">{p.title}</p>
                <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-bold">{formatPaise(p.pricePaise)}</span>
                  {off ? (
                    <>
                      <span className="text-black/45 line-through">{formatPaise(p.mrpPaise)}</span>
                      <span className="font-semibold text-[#c2410c]">({off}% OFF)</span>
                    </>
                  ) : null}
                </p>
                <p
                  className={cn(
                    "mt-1 text-xs font-semibold",
                    stock.tone === "out" ? "text-black/45" : stock.tone === "low" ? "text-[#c2410c]" : "text-[#15803d]",
                  )}
                >
                  {stock.text}
                </p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
