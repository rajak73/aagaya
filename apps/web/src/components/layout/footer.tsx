import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { FooterAccountLinks } from "./footer-account";

// 44px-tall tap targets (same as FooterAccountLinks; a "use client" module can't share constants with this server component).
const footerLink = "inline-flex min-h-11 items-center text-paper/80 hover:text-volt";

export function Footer() {
  return (
    <footer data-surface="dark" className="relative mt-auto overflow-hidden border-t-2 border-ink bg-ink text-paper">
      <div className="mx-auto max-w-6xl px-4 pt-14 pb-8 sm:px-6">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-2.5">
              <LogoMark className="size-10" />
              <span className="display text-3xl normal-case">AaGaya</span>
            </div>
            <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-paper/70">
              Back-in-stock alerts for Indian sneakerheads and fashion shoppers. Your size is back — you hear first.
            </p>
          </div>
          <nav aria-label="Product">
            <p className="font-mono text-[11px] tracking-[0.18em] text-paper/50 uppercase">Product</p>
            <ul className="mt-2 text-[15px]">
              <li><Link className={footerLink} href="/#track">Track a link</Link></li>
              <li><Link className={footerLink} href="/#how">How it works</Link></li>
              <li><Link className={footerLink} href="/demo-store">Demo store</Link></li>
              <li><Link className={footerLink} href="/#faq">FAQ</Link></li>
            </ul>
          </nav>
          <nav aria-label="Account">
            <p className="font-mono text-[11px] tracking-[0.18em] text-paper/50 uppercase">You</p>
            <FooterAccountLinks />
          </nav>
        </div>

        <p
          aria-hidden
          className="display pointer-events-none mt-12 -mb-3 text-[23vw] leading-[0.8] text-paper/[0.06] select-none md:text-[180px]"
        >
          Aa gaya!
        </p>
        <div className="flex flex-col gap-3 border-t border-paper/15 pt-6 text-[13px] text-paper/55 sm:flex-row sm:items-center sm:justify-between">
          <p>
            Free for shoppers. We may earn a commission when you buy through our links — you pay the store&apos;s price, never more.
          </p>
          <p className="shrink-0">Made in India, with a lot of chai.</p>
        </div>
      </div>
    </footer>
  );
}
