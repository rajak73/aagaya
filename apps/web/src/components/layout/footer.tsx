import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { LEGAL, mailto } from "@/lib/legal";
import { launchMode } from "@/server/config";
import { FooterAccountLinks } from "./footer-account";

// 44px-tall tap targets (same as FooterAccountLinks; a "use client" module can't share constants with this server component).
const footerLink = "inline-flex min-h-11 items-center text-paper/70 transition-colors hover:text-paper";

export function Footer() {
  const waitlist = launchMode() === "waitlist";
  return (
    <footer data-surface="dark" className="relative mt-auto overflow-hidden bg-ink text-paper print:hidden">
      <div className="mx-auto max-w-6xl px-5 pt-14 pb-8 sm:px-6 sm:pt-16 lg:px-8">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[1.6fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1">
            <div className="flex items-center gap-2.5">
              <LogoMark className="size-9" />
              <span className="display text-[26px] normal-case">AaGaya</span>
            </div>
            <p className="mt-4 max-w-[22em] text-[15px] leading-6 text-paper/60">
              Back-in-stock alerts for Indian sneakerheads and fashion shoppers. Your size is back — you hear first.
            </p>
          </div>
          <nav aria-label="Product">
            <p className="eyebrow !text-paper/45">Product</p>
            <ul className="mt-3 text-[15px]">
              {waitlist ? (
                <li><Link className={footerLink} href="/#join">Join the waitlist</Link></li>
              ) : (
                <li><Link className={footerLink} href="/#track">Track a link</Link></li>
              )}
              <li><Link className={footerLink} href="/#how">How it works</Link></li>
              <li><Link className={footerLink} href="/demo-store">Demo store</Link></li>
              <li><Link className={footerLink} href="/#faq">FAQ</Link></li>
            </ul>
          </nav>
          <nav aria-label="Account">
            <p className="eyebrow !text-paper/45">You</p>
            <FooterAccountLinks />
          </nav>
        </div>

        <p
          aria-hidden
          className="display pointer-events-none mt-12 mb-8 text-[22vw] leading-[0.82] text-paper/[0.05] select-none md:text-[160px]"
        >
          Aa gaya!
        </p>
        <div className="border-t border-paper/10 pt-6 text-[13px] leading-5 text-paper/45">
          <nav aria-label="Legal" className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <Link className="inline-flex min-h-11 items-center text-paper/70 transition-colors hover:text-paper" href="/privacy">
              Privacy
            </Link>
            <Link className="inline-flex min-h-11 items-center text-paper/70 transition-colors hover:text-paper" href="/terms">
              Terms
            </Link>
            <a className="inline-flex min-h-11 items-center text-paper/70 transition-colors hover:text-paper" href={mailto(LEGAL.contactEmail)}>
              Contact · {LEGAL.contactEmail}
            </a>
          </nav>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p>Free for shoppers. We may earn a commission when you buy through our links. You pay the store&apos;s price, never more.</p>
            <p className="shrink-0">
              © {new Date().getFullYear()} {LEGAL.company}. Made in India, with a lot of chai.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
