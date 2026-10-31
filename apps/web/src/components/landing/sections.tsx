import Link from "next/link";
import { ArrowRight, ArrowUpRight, Check, Mail, MessageCircle, Plus, Send, Smartphone } from "lucide-react";
import { WAITLIST_STORE_OPTIONS } from "@aagaya/shared";
import { SectionLabel } from "@/components/ui/bits";
import { LinkButton } from "@/components/ui/button";
import type { StoreDTO } from "@/lib/contracts";
import { cn } from "@/lib/utils";

/** Page container: 1152px max, 20 / 24 / 32px gutters. */
export const container = "mx-auto w-full max-w-6xl px-5 sm:px-6 lg:px-8";

export function SectionHead({
  eyebrow,
  title,
  lead,
  className,
  tone = "light",
}: {
  eyebrow: string;
  title: React.ReactNode;
  lead?: React.ReactNode;
  className?: string;
  tone?: "light" | "dark";
}) {
  return (
    <div className={cn("flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-12", className)}>
      <div>
        <SectionLabel className={tone === "dark" ? "!text-paper/55" : undefined}>{eyebrow}</SectionLabel>
        <h2 className={cn("display mt-3 text-[40px] sm:text-[56px]", tone === "dark" && "text-paper")}>{title}</h2>
      </div>
      {lead ? (
        <p className={cn("max-w-[26em] text-[17px] leading-[26px] lg:pb-1.5", tone === "dark" ? "text-paper/65" : "text-muted")}>{lead}</p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ marquee */

const MARQUEE = [
  "UK 9 aa gaya",
  "M wapas aaya on AJIO",
  "Size 32 restocked",
  "UK 10 is back",
  "XL in stock — jaldi karo",
  "UK 7 dropped again",
  "L back at ₹1,299",
];

export function Marquee() {
  return (
    <div className="relative overflow-hidden py-6" aria-hidden>
      <div className="-mx-6 -rotate-1 bg-ink py-3">
        <div className="flex w-max animate-marquee">
          {[0, 1].map((copy) => (
            <div key={copy} className="flex shrink-0 items-center">
              {MARQUEE.map((m) => (
                <span key={m + copy} className="display flex items-center text-[22px] text-paper sm:text-[26px]">
                  <span className="px-5">{m}</span>
                  <span className="text-[16px] text-volt">✦</span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ how it works */

function StepVisual({ step }: { step: 1 | 2 | 3 }) {
  if (step === 1) {
    return (
      <div className="flex h-12 items-center gap-2 rounded-xl border border-line-strong bg-paper pr-1.5 pl-3">
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted">myntra.com/sneakers/…/buy</span>
        <span className="shrink-0 rounded-lg bg-ink px-3 py-1.5 text-[12px] font-semibold text-paper">Track</span>
      </div>
    );
  }
  if (step === 2) {
    const sizes = [
      { s: "UK 7", state: "out" },
      { s: "UK 8", state: "in" },
      { s: "UK 9", state: "on" },
      { s: "UK 10", state: "out" },
    ] as const;
    return (
      <div className="flex gap-2 pt-3">
        {sizes.map(({ s, state }) => (
          <span
            key={s}
            className={cn(
              "relative flex h-12 flex-1 items-center justify-center rounded-xl text-[13px] font-semibold",
              state === "on" && "border-2 border-ink bg-volt",
              state === "in" && "border border-mint/40 bg-mint-soft/70 text-mint-ink",
              state === "out" && "border border-dashed border-ink/25 bg-paper text-faint",
            )}
          >
            {s}
            {state === "on" ? (
              <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-ink px-1.5 py-0.5 text-[10px] leading-none font-semibold whitespace-nowrap text-paper">
                12 waiting
              </span>
            ) : null}
          </span>
        ))}
      </div>
    );
  }
  const channels = [
    { icon: MessageCircle, label: "WhatsApp", cls: "text-[#1a9e55]" },
    { icon: Send, label: "Telegram", cls: "text-sky" },
    { icon: Smartphone, label: "Push", cls: "text-ink" },
    { icon: Mail, label: "Email", cls: "text-ink" },
  ];
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {channels.map(({ icon: Icon, label, cls }) => (
        <span key={label} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-paper px-3 text-[12px] font-semibold">
          <Icon className={cn("size-3.5", cls)} aria-hidden /> {label}
        </span>
      ))}
    </div>
  );
}

const STEPS = [
  { n: "01", title: "Paste the link", body: "Copy the product link from the Myntra, AJIO or store app. Share button, address bar, whatever." },
  { n: "02", title: "Pick sold-out sizes", body: "Tap the sizes you want. Add a price target if you only want it under ₹X." },
  { n: "03", title: "Aa gaya! Get pinged", body: "WhatsApp, Telegram, browser push or email, the second it's back. Tap Buy, done." },
] as const;

const FACTS = [
  { value: "1–5 min", label: "Every listing checked, round the clock" },
  { value: "1 ping", label: "Per restock, per size. No promos, no daily digests" },
  { value: "₹0", label: "For shoppers. You pay the store's price, never more" },
];

export function HowItWorks() {
  return (
    <section id="how" className={cn(container, "scroll-mt-20 py-16 sm:py-28")}>
      <SectionHead
        eyebrow="How it works"
        title={
          <>
            Three taps.
            <br />
            Zero refreshing.
          </>
        }
        lead="Stop opening the app 40 times a day to check if UK 9 is back. That's our job now."
      />
      <ol className="mt-10 grid gap-4 sm:mt-14 md:grid-cols-3 md:gap-5">
        {STEPS.map((s, i) => (
          <li key={s.n} className="surface flex flex-col rounded-3xl p-6">
            <span className="font-mono text-[12px] font-medium text-faint">{s.n}</span>
            <h3 className="mt-3 text-xl leading-7 font-semibold tracking-[-0.015em]">{s.title}</h3>
            <p className="mt-1.5 text-[15px] leading-[22px] text-muted">{s.body}</p>
            <div className="mt-auto pt-6">
              <StepVisual step={(i + 1) as 1 | 2 | 3} />
            </div>
          </li>
        ))}
      </ol>
      <dl className="mt-10 grid gap-6 border-t border-line pt-8 sm:grid-cols-3 sm:gap-8">
        {FACTS.map((f) => (
          <div key={f.value} className="flex items-baseline gap-4 sm:block">
            <dt className="sr-only">{f.label}</dt>
            <dd className="w-28 shrink-0 text-[28px] leading-8 font-semibold tracking-[-0.02em] whitespace-nowrap tabular-nums sm:w-auto">{f.value}</dd>
            <dd className="text-sm leading-5 text-muted sm:mt-1">{f.label}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/* ------------------------------------------------------------------ demo */

function DemoVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[380px]" aria-hidden>
      <div className="rounded-2xl bg-card p-4 text-ink shadow-e3">
        <div className="flex items-center justify-between">
          <p className="font-mono text-[11px] font-medium tracking-[0.12em] text-muted uppercase">Store admin · Gully Market</p>
          <span className="size-2 rounded-full bg-mint" />
        </div>
        <div className="mt-3 flex items-center gap-3 rounded-xl bg-paper p-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/demo/sunset-runner-2.svg" alt="" className="size-12 rounded-lg bg-[#ffe3d6]" />
          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold">Sunset Runner 2</p>
            <p className="text-[12px] text-muted">Bandra Kicks · ₹6,499</p>
          </div>
        </div>
        <ul className="mt-2 divide-y divide-line">
          {[
            { s: "UK 8", on: false },
            { s: "UK 9", on: true },
          ].map(({ s, on }) => (
            <li key={s} className="flex items-center justify-between py-2.5">
              <span>
                <span className="block text-[14px] font-semibold">{s}</span>
                <span className={cn("block text-[12px] font-medium", on ? "text-mint-ink" : "text-faint")}>{on ? "In stock · 3 left" : "Sold out"}</span>
              </span>
              <span className={cn("flex h-6 w-10 items-center rounded-full p-[3px]", on ? "justify-end bg-ink" : "bg-[#aaa38f]")}>
                <span className={cn("size-[18px] rounded-full", on ? "bg-volt" : "bg-card")} />
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="relative z-10 mx-auto -mt-3 flex w-[92%] items-center gap-3 rounded-2xl border border-ink-3 bg-ink-2 p-3 text-paper shadow-e3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-volt text-ink">
          <Check className="size-5" strokeWidth={3} />
        </span>
        <span className="min-w-0">
          <span className="block text-[14px] font-semibold">Aa gaya! UK 9 is back</span>
          <span className="block truncate text-[12px] text-paper/60">Sunset Runner 2 · tap to buy before it&apos;s gone</span>
        </span>
      </div>
    </div>
  );
}

export function DemoSection({ devTools, waitlist }: { devTools: boolean; waitlist: boolean }) {
  return (
    <section id="demo" data-surface="dark" className="scroll-mt-20 bg-ink text-paper">
      <div className={cn(container, "grid items-center gap-12 py-16 sm:py-24 lg:grid-cols-[1.1fr_1fr] lg:gap-16")}>
        <div>
          <SectionLabel className="!text-paper/55">{waitlist ? "Try it before launch" : "Try the demo"}</SectionLabel>
          <h2 className="display mt-3 text-[40px] text-paper sm:text-[56px]">
            Don&apos;t wait.
            <br />
            Restock it yourself.
          </h2>
          <p className="mt-5 max-w-[30em] text-[17px] leading-[26px] text-paper/65">
            Gully Market is a pretend shop with pretend kicks, wired to the real AaGaya. Watch a sold-out size, flip it back in
            stock from the store admin, and feel the alert land in seconds.
          </p>
          <ol className="mt-6 space-y-2.5 text-[15px] text-paper/80">
            {["Open a product and tap “Track this on AaGaya”", "Pick a sold-out size, log in with a WhatsApp code", "Restock it from Store admin. Aa gaya!"].map((t, i) => (
              <li key={t} className="flex gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-paper/10 font-mono text-[12px] text-paper">{i + 1}</span>
                {t}
              </li>
            ))}
          </ol>
          <div className="mt-8 grid gap-3 sm:flex sm:flex-wrap">
            <LinkButton href="/demo-store" variant="volt" size="lg" className="w-full border-volt shadow-[0_3px_0_0_#7fa81c] sm:w-auto">
              Open the demo store <ArrowRight aria-hidden />
            </LinkButton>
            {devTools ? (
              <LinkButton href="/dev/outbox" variant="dark-outline" size="lg" className="w-full sm:w-auto">
                See the outbox <ArrowUpRight aria-hidden />
              </LinkButton>
            ) : null}
          </div>
        </div>
        <DemoVisual />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ stores */

/** Neutral monogram: we don't have the stores' marks, so no fake brand colours either. */
function StoreMark({ name }: { name: string }) {
  return (
    <span
      className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-paper text-[17px] font-semibold tracking-[-0.02em] text-ink"
      aria-hidden
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function StoresSection({ stores, waitlist }: { stores: StoreDTO[]; waitlist: boolean }) {
  const featured = stores.filter((s) => s.adapter === "myntra" || s.adapter === "ajio");
  const boutiques = stores.filter((s) => s.adapter === "shopify");
  const soon = WAITLIST_STORE_OPTIONS.filter((o) => !o.supported && o.id !== "other");
  const liveLabel = waitlist ? "Live at launch" : "Live";

  return (
    <section id="stores" className="scroll-mt-20 border-y border-line bg-paper-2/60">
      <div className={cn(container, "py-16 sm:py-28")}>
        <SectionHead
          eyebrow="Stores"
          title="Works where you shop"
          lead={
            waitlist
              ? "Myntra, AJIO and India's best sneaker stores on day one. Tell us where else you shop after you join: the most-asked get added first."
              : "Paste any link: if we can't track it yet, we'll say so, and every request counts as a vote."
          }
        />

        <div className="mt-10 grid gap-4 sm:mt-14 lg:grid-cols-[1fr_1.5fr]">
          <div className="grid gap-4">
          {featured.map((s) => (
            <div key={s.slug} className="surface flex items-center gap-4 rounded-2xl p-5">
              <StoreMark name={s.name} />
              <div className="min-w-0 flex-1">
                <p className="text-[17px] leading-6 font-semibold">{s.name}</p>
                <p className="truncate text-[13px] text-muted">{s.domain}</p>
              </div>
              <span className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md bg-mint-soft px-2 text-xs font-semibold whitespace-nowrap text-mint-ink">
                <span className="size-1.5 rounded-full bg-mint" aria-hidden /> {liveLabel}
              </span>
            </div>
          ))}
          </div>
          {boutiques.length ? (
            <div className="surface rounded-2xl p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[17px] leading-6 font-semibold">
                  {boutiques.length} sneaker &amp; streetwear stores
                </p>
                <span className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md bg-mint-soft px-2 text-xs font-semibold whitespace-nowrap text-mint-ink">
                  <span className="size-1.5 rounded-full bg-mint" aria-hidden /> {liveLabel}
                </span>
              </div>
              <p className="mt-0.5 text-[13px] text-muted">Shopify-powered drops, checked just as closely.</p>
              <ul className="mt-4 flex flex-wrap gap-1.5">
                {boutiques.map((s) => (
                  <li key={s.slug} title={s.domain} className="inline-flex h-8 items-center rounded-full border border-line bg-paper px-3 text-[13px] font-semibold">
                    {s.name}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
          <p className="shrink-0 text-sm font-semibold text-muted">Coming soon</p>
          <ul className="flex flex-wrap gap-1.5">
            {soon.map((o) => (
              <li key={o.id} className="inline-flex h-8 items-center rounded-full border border-line bg-card/40 px-3 text-[13px] font-medium text-muted">
                {o.label}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ FAQ */

export function Faq({ items }: { items: { q: string; a: React.ReactNode }[] }) {
  return (
    <section id="faq" className={cn(container, "grid scroll-mt-20 gap-8 py-16 sm:py-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:gap-16")}>
      <div>
        <SectionLabel>FAQ</SectionLabel>
        <h2 className="display mt-3 text-[40px] sm:text-[56px]">Seedha jawab</h2>
        <p className="mt-4 hidden max-w-[22em] text-[15px] leading-6 text-muted lg:block">
          Something else?{" "}
          <Link href="/demo-store" className="font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
            The demo store
          </Link>{" "}
          answers most questions in 30 seconds.
        </p>
      </div>
      <div className="min-w-0">
      <div className="divide-y divide-line border-y border-line">
        {items.map((f) => (
          <details key={f.q} className="group [&[open]_.faq-icon]:rotate-45">
            <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 rounded-lg py-4 text-[17px] leading-6 font-semibold transition-colors hover:text-ink/80">
              {f.q}
              <span className="faq-icon grid size-8 shrink-0 place-items-center rounded-full bg-paper-2 transition-[transform,background-color] duration-200 group-open:bg-ink group-open:text-paper">
                <Plus className="size-4" aria-hidden />
              </span>
            </summary>
            <div className="max-w-[40em] pb-6 text-[15px] leading-6 text-ink/75">{f.a}</div>
          </details>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted lg:hidden">
        Something else?{" "}
        <Link href="/demo-store" className="font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
          The demo store
        </Link>{" "}
        answers most questions in 30 seconds.
      </p>
      </div>
    </section>
  );
}
