import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, FlaskConical } from "lucide-react";
import { DemoStoreBell } from "@/components/demo-store/demo-store-bell";
import { devToolsEnabled } from "@/server/config";

export const metadata: Metadata = {
  // Root template adds " · AaGaya" to the default; product pages read "Name · Gully Market (demo) · AaGaya".
  title: { default: "Gully Market (demo)", template: "%s · Gully Market (demo) · AaGaya" },
  description: "A pretend shop for trying AaGaya end to end: watch a sold-out size, restock it yourself, get the alert.",
};

export default function DemoStoreLayout({ children }: LayoutProps<"/demo-store">) {
  const isDev = devToolsEnabled();
  return (
    <div className="flex min-h-dvh flex-col bg-white text-[#1d1d1f]">
      <div data-surface="dark" className="bg-ink text-paper">
        <div className="mx-auto flex min-h-11 max-w-6xl items-center gap-3 px-4 py-1.5 text-[13px] sm:px-6">
          <FlaskConical className="hidden size-4 shrink-0 text-volt sm:block" aria-hidden />
          <p className="min-w-0 flex-1 truncate">
            <span className="font-semibold text-volt">Demo store</span>
            <span className="text-paper/70 sm:hidden"> · nothing&apos;s for sale</span>
            <span className="hidden text-paper/70 sm:inline"> — pretend products for trying AaGaya. Nothing here is for sale.</span>
          </p>
          {isDev ? (
            <Link href="/dev/outbox" className="hidden min-h-11 shrink-0 items-center font-semibold text-paper/80 underline-offset-4 hover:text-volt hover:underline sm:inline-flex">
              Outbox
            </Link>
          ) : null}
          <DemoStoreBell />
          <Link href="/" className="inline-flex min-h-11 shrink-0 items-center gap-1 font-semibold text-paper hover:text-volt">
            <ArrowLeft className="size-3.5" aria-hidden /> AaGaya
          </Link>
        </div>
      </div>
      <header className="sticky top-0 z-30 border-b border-black/10 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href="/demo-store" className="flex items-center gap-2.5 rounded-lg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/demo/logo.svg" alt="" className="size-9 rounded-[10px]" />
            <span className="leading-tight">
              <span className="block text-[17px] font-extrabold tracking-tight">GULLY MARKET</span>
              <span className="block text-[11px] font-medium tracking-wide text-black/50">by AaGaya Demo Store</span>
            </span>
          </Link>
          <nav aria-label="Shop" className="ml-auto hidden items-center gap-6 text-sm font-semibold text-black/70 sm:flex">
            <Link href="/demo-store" className="hover:text-black">Sneakers</Link>
            <Link href="/demo-store" className="hover:text-black">Apparel</Link>
            <Link href="/demo-store" className="hover:text-black">New drops</Link>
          </nav>
        </div>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="border-t border-black/10 bg-[#fafafa]">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-sm text-black/55 sm:flex-row sm:justify-between sm:px-6">
          <p>Gully Market is a fictional shop. Brands, products and prices are made up.</p>
          <Link href="/" className="font-semibold text-black/80 hover:text-black">
            Built to demo AaGaya →
          </Link>
        </div>
      </footer>
    </div>
  );
}
