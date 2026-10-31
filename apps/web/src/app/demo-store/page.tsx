import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { DemoGrid } from "@/components/demo-store/demo-grid";
import { safely } from "@/lib/safe";
import { listDemoProducts } from "@/server/data";

export const metadata: Metadata = { title: { absolute: "Gully Market (demo) · AaGaya" } };

export default async function DemoStorePage() {
  const products = await safely("listDemoProducts", listDemoProducts, []);
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <section className="relative mt-5 overflow-hidden rounded-2xl bg-[#1d1d1f] px-6 py-10 text-white sm:mt-8 sm:px-10 sm:py-14">
        <div
          aria-hidden
          className="absolute -right-16 -bottom-24 size-72 rounded-full bg-[#ff6b4a] opacity-90 sm:size-96"
        />
        <div aria-hidden className="absolute right-24 -top-20 size-44 rounded-full bg-[#e8a317] opacity-80 sm:right-48" />
        <div className="relative max-w-md">
          <p className="text-xs font-bold tracking-[0.2em] text-white/60 uppercase">This week&apos;s drop</p>
          <h1 className="mt-3 text-4xl font-black tracking-tight sm:text-5xl">Fresh pairs. Gone fast.</h1>
          <p className="mt-3 text-white/70">
            Half of these are sold out in popular sizes. Perfect — that&apos;s exactly what you need to try AaGaya.
          </p>
          <Link
            href="#shop"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-bold text-black transition hover:bg-white/90"
          >
            Shop the drop <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </section>

      <section className="mt-6 rounded-2xl border-2 border-dashed border-black/15 bg-[#fafafa] p-4 text-sm sm:p-5">
        <p className="font-bold">How to demo AaGaya in 30 seconds</p>
        <ol className="mt-2 grid gap-1.5 text-black/65 sm:grid-cols-3 sm:gap-4">
          <li><b className="text-black">1.</b> Open a product and hit <b className="text-black">Track this on AaGaya</b>.</li>
          <li><b className="text-black">2.</b> Watch a sold-out size and log in with the dev code.</li>
          <li><b className="text-black">3.</b> Back here, use <b className="text-black">Store admin</b> to restock it. Alert lands in seconds.</li>
        </ol>
      </section>

      <div id="shop" className="mt-10 mb-5 flex scroll-mt-24 items-baseline justify-between">
        <h2 className="text-2xl font-black tracking-tight">All products</h2>
        <p className="text-sm text-black/50">{products.length} items</p>
      </div>
      <DemoGrid initial={products} />
    </div>
  );
}
