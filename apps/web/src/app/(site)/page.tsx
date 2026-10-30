import Link from "next/link";
import { ArrowRight, ArrowUpRight, BellRing, Mail, MessageCircle, Plus, Send, Smartphone } from "lucide-react";
import { hasLiveCounters } from "@/components/landing/counter-rules";
import { Counters } from "@/components/landing/counters";
import { PhoneMockup } from "@/components/landing/phone-mockup";
import { PasteLinkForm } from "@/components/paste-link-form";
import { LiveDot, SectionLabel, Sticker } from "@/components/ui/bits";
import { LinkButton } from "@/components/ui/button";
import { ADAPTER_LABEL, FALLBACK_STORES, isNeutralAccent, storeColors, storeInitials } from "@/lib/stores";
import { demoProductUrl } from "@/lib/demo";
import { safely } from "@/lib/safe";
import { devToolsEnabled } from "@/server/config";
import { getPublicStats, listSupportedStores } from "@/server/data";

const CHIP_COLORS = ["#c6ff3d", "#ff5a36", "#2aabee", "#ffb547", "#121210", "#16b26a"];

const ZERO_STATS = { productsTracked: 0, activeWatches: 0, restocksDetected: 0, alertsSent: 0 };

const MARQUEE = [
  "UK 9 aa gaya",
  "M wapas aaya on AJIO",
  "Size 32 restocked",
  "UK 10 is back",
  "XL in stock — jaldi karo",
  "UK 7 dropped again",
  "L back at ₹1,299",
];

const FAQ = [
  {
    q: "Is it really free?",
    a: "Yes, free for shoppers. When you tap “Buy now” in an alert we send you to the store through an affiliate link, and the store may pay us a small commission. You pay exactly the store's price — never a rupee more.",
  },
  {
    q: "Which stores work?",
    a: "Myntra, AJIO and the sneaker & streetwear stores listed above. Paste a link from anywhere else and we'll tell you straight away instead of pretending — and count it as a vote for adding that store next.",
  },
  {
    q: "How fast are the alerts?",
    a: "We check each listing every 1–5 minutes; the more people watching it, the more often we check. One check covers every size and every watcher, so an alert usually lands within a few minutes of the restock. Hyped drops can still sell out in seconds, so keep notifications on.",
  },
  {
    q: "Will you spam me?",
    a: "No. You get one alert per restock for each size you're watching — then that watch goes quiet until you tap “watch again”. No promos, no daily digests, no selling your number. Pause or delete a watch any time.",
  },
  {
    q: "Why do you need my phone number?",
    a: "It's your login (a one-time code, no password) and where WhatsApp alerts go. You can switch WhatsApp off and use Telegram, browser push or email instead.",
  },
];

function StepVisual({ step }: { step: 1 | 2 | 3 }) {
  if (step === 1) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border-2 border-ink bg-card p-1.5 pl-3 shadow-hard-sm">
        <span className="truncate font-mono text-xs text-muted">myntra.com/sneakers/…/buy</span>
        <span className="ml-auto shrink-0 rounded-xl border-2 border-ink bg-volt px-2.5 py-1 text-xs font-bold">Track</span>
      </div>
    );
  }
  if (step === 2) {
    return (
      <div className="flex flex-wrap gap-2">
        {["UK 7", "UK 8", "UK 9", "UK 10"].map((s) => (
          <span
            key={s}
            className={
              s === "UK 9"
                ? "relative rounded-xl border-2 border-ink bg-volt px-3 py-2 text-sm font-bold shadow-hard-sm"
                : s === "UK 8"
                  ? "rounded-xl border-2 border-ink/15 bg-card px-3 py-2 text-sm font-bold text-ink"
                  : "rounded-xl border-2 border-dashed border-ink/30 bg-paper px-3 py-2 text-sm font-bold text-faint line-through decoration-2"
            }
          >
            {s}
            {s === "UK 9" ? (
              <span className="absolute -top-2.5 -right-3 rotate-6 rounded-full border-2 border-ink bg-ink px-1.5 text-[10px] font-bold text-volt">
                12 waiting
              </span>
            ) : null}
          </span>
        ))}
      </div>
    );
  }
  const channels = [
    { icon: MessageCircle, label: "WhatsApp" },
    { icon: Send, label: "Telegram" },
    { icon: Smartphone, label: "Push" },
    { icon: Mail, label: "Email" },
  ];
  return (
    <div className="flex flex-wrap gap-2">
      {channels.map(({ icon: Icon, label }) => (
        <span key={label} className="inline-flex items-center gap-1.5 rounded-full border-2 border-ink bg-card px-2.5 py-1 text-xs font-bold">
          <Icon className="size-3.5" aria-hidden /> {label}
        </span>
      ))}
    </div>
  );
}

export default async function HomePage() {
  const [apiStores, stats] = await Promise.all([
    safely("listSupportedStores", listSupportedStores, []),
    safely("getPublicStats", getPublicStats, ZERO_STATS),
  ]);
  // Until real store adapters are registered, show the stores we're launching with (+ the live demo store).
  const allStores = apiStores.some((s) => s.adapter !== "demo")
    ? apiStores
    : [...FALLBACK_STORES.filter((s) => s.adapter !== "demo"), ...(apiStores.length ? apiStores : FALLBACK_STORES.filter((s) => s.adapter === "demo"))];
  // Big marketplaces + the demo store get cards; Shopify boutiques become sticker chips.
  const featured = [
    ...allStores.filter((s) => s.adapter === "myntra" || s.adapter === "ajio"),
    ...allStores.filter((s) => s.adapter === "demo"),
  ];
  const boutiques = allStores.filter((s) => s.adapter === "shopify");
  const demoUrl = demoProductUrl();
  const realStoreCount = allStores.filter((s) => s.adapter !== "demo").length;
  const live = hasLiveCounters(stats);

  return (
    <>
      {/* ------------------------------------------------------------ hero */}
      <section id="track" className="relative overflow-hidden bg-dots scroll-mt-20">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-40 -right-40 size-[520px] rounded-full bg-volt/35 blur-3xl lg:top-0 lg:right-0"
        />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pt-8 pb-14 sm:px-6 sm:pt-14 lg:grid-cols-[1.15fr_0.85fr] lg:gap-8 lg:pt-16 lg:pb-24">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-card px-3 py-1.5 text-[13px] font-semibold">
                <LiveDot /> Back-in-stock alerts · India
              </span>
            </div>
            <h1 className="display mt-6 text-[76px] sm:text-[104px] lg:text-[120px]">
              Size sold
              <br />
              out?{" "}
              <span className="relative inline-block whitespace-nowrap">
                <span aria-hidden className="absolute inset-x-[-0.08em] top-[0.12em] bottom-[0.02em] -z-0 -rotate-2 rounded-lg bg-volt" />
                <span className="relative">Aa jayega.</span>
              </span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink/75 sm:text-xl">
              Paste a <b className="text-ink">Myntra</b>, <b className="text-ink">AJIO</b> or sneaker-store link, pick the sizes that are
              gone, and we&apos;ll WhatsApp you the second one restocks. Free. No app to install.
            </p>
            <PasteLinkForm className="mt-8 max-w-xl" demoUrl={demoUrl} />
            <p className="mt-5 flex items-center gap-2 text-sm text-muted">
              <BellRing className="size-4" aria-hidden />
              One ping per restock. No spam, pakka.
            </p>
          </div>
          <div className="relative pb-4 lg:pl-6">
            <PhoneMockup />
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ marquee */}
      <div className="relative overflow-hidden py-5" aria-hidden>
        <div className="-mx-6 -rotate-[1.6deg] border-y-2 border-ink bg-ink py-3.5">
          <div className="flex w-max animate-marquee">
            {[0, 1].map((copy) => (
              <div key={copy} className="flex shrink-0 items-center">
                {MARQUEE.map((m) => (
                  <span key={m + copy} className="display flex items-center text-[30px] text-paper">
                    <span className="px-5">{m}</span>
                    <span className="text-volt">✦</span>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------ how it works */}
      <section id="how" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <SectionLabel>How it works</SectionLabel>
            <h2 className="display mt-3 text-5xl sm:text-7xl">
              Three taps.
              <br />
              Zero refreshing.
            </h2>
          </div>
          <p className="max-w-sm text-lg text-ink/70">Stop opening the app 40 times a day to check if UK 9 is back. That&apos;s our job now.</p>
        </div>

        <ol className="mt-12 grid gap-5 md:grid-cols-3">
          {(
            [
              { n: "01", title: "Paste the link", body: "Copy the product link from the Myntra, AJIO or store app — share button, address bar, whatever.", rot: "md:-rotate-1" },
              { n: "02", title: "Pick sold-out sizes", body: "Tap the sizes you want. Add a price target if you only want it under ₹X.", rot: "md:rotate-1" },
              { n: "03", title: "Aa gaya! Get pinged", body: "WhatsApp, Telegram, browser push, email — the second it's back. Tap Buy, done.", rot: "md:-rotate-[0.6deg]" },
            ] as const
          ).map((s, i) => (
            <li key={s.n} className={`group flex flex-col rounded-3xl border-2 border-ink bg-card p-6 shadow-hard transition hover:-translate-y-1 hover:shadow-hard-lg ${s.rot}`}>
              <div className="flex items-center justify-between">
                <span className="display text-5xl text-ink/15 transition group-hover:text-ink sm:text-6xl">{s.n}</span>
                {i === 2 ? <Sticker rotate={6}>Aa gaya!</Sticker> : null}
              </div>
              <h3 className="mt-3 text-2xl font-bold tracking-tight sm:mt-4">{s.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">{s.body}</p>
              <div className="mt-6 pt-1">
                <StepVisual step={(i + 1) as 1 | 2 | 3} />
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* ------------------------------------------------------------ stores */}
      <section id="stores" className="border-y-2 border-ink bg-paper-2">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <SectionLabel>Supported stores</SectionLabel>
          <h2 className="display mt-3 text-5xl sm:text-6xl">Works where you shop</h2>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {featured.map((s, i) => {
              const { bg, fg } = storeColors(s.accentColor);
              const isDemo = s.adapter === "demo";
              const inner = (
                <>
                  <div className="flex items-start justify-between">
                    <span
                      className="grid size-14 place-items-center rounded-2xl border-2 border-ink text-lg font-black shadow-hard-sm"
                      style={{ backgroundColor: bg, color: fg, rotate: `${i % 2 ? 4 : -4}deg` }}
                      aria-hidden
                    >
                      {storeInitials(s.name)}
                    </span>
                    <span className="rounded-full border-2 border-ink/15 px-2 py-0.5 font-mono text-[10px] tracking-wider text-muted uppercase">
                      {ADAPTER_LABEL[s.adapter]}
                    </span>
                  </div>
                  <p className="mt-4 text-2xl font-bold tracking-tight sm:mt-6">{s.name}</p>
                  <p className="mt-0.5 truncate text-sm text-muted">{isDemo ? "Pretend shop · restock it yourself" : s.domain}</p>
                  {isDemo ? (
                    <span className="mt-4 inline-flex items-center gap-1 text-sm font-bold">
                      Try it now <ArrowRight className="size-4 transition group-hover:translate-x-1" aria-hidden />
                    </span>
                  ) : null}
                  <span aria-hidden className="absolute inset-x-0 bottom-0 h-1.5" style={{ backgroundColor: bg }} />
                </>
              );
              return (
                <li key={s.slug}>
                  {isDemo ? (
                    <Link
                      href="/demo-store"
                      className="group relative block h-full overflow-hidden rounded-3xl border-2 border-ink bg-card p-5 pb-6 shadow-hard transition hover:-translate-y-1 hover:shadow-hard-lg"
                    >
                      {inner}
                    </Link>
                  ) : (
                    <div className="relative h-full overflow-hidden rounded-3xl border-2 border-ink bg-card p-5 pb-6">{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
          {boutiques.length ? (
            <div className="mt-10">
              <p className="text-lg font-bold">
                + {boutiques.length} sneaker &amp; streetwear stores <span className="font-normal text-muted">(Shopify-powered)</span>
              </p>
              <ul className="mt-4 flex flex-wrap gap-2.5">
                {boutiques.map((s, i) => {
                  const { bg, fg } = storeColors(isNeutralAccent(s.accentColor) ? CHIP_COLORS[i % CHIP_COLORS.length] : s.accentColor);
                  return (
                    <li
                      key={s.slug}
                      style={{ rotate: `${[-2, 1.5, -1, 2, 0][i % 5]}deg` }}
                      className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-card py-1 pr-3.5 pl-1 text-[15px] font-bold shadow-hard-sm"
                      title={s.domain}
                    >
                      <span className="grid size-7 place-items-center rounded-full text-[10px] font-black" style={{ backgroundColor: bg, color: fg }} aria-hidden>
                        {storeInitials(s.name)}
                      </span>
                      {s.name}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          <p className="mt-6 text-sm text-muted">More stores are on the way. Paste any link — we&apos;ll tell you honestly if we can&apos;t track it yet, and every request counts as a vote.</p>
        </div>
      </section>

      {/* ------------------------------------------------------------ live counters */}
      <section data-surface="dark" className="bg-ink text-paper">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.18em] text-paper/60 uppercase">
                <LiveDot /> {live ? "Live from our servers" : "How the radar works"}
              </p>
              <h2 className="display mt-3 text-5xl text-paper sm:text-6xl">The restock radar</h2>
            </div>
            <p className="max-w-sm text-paper/65">One check per listing serves every watcher of every size — so the more of us watch, the faster everyone hears.</p>
          </div>
          <div className="mt-10">
            <Counters stats={stats} storeCount={realStoreCount} />
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ demo CTA */}
      <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
        <div className="relative overflow-hidden rounded-[36px] border-2 border-ink bg-volt p-7 shadow-hard-lg sm:p-12">
          <div className="grid items-center gap-10 lg:grid-cols-[1.2fr_1fr]">
            <div className="relative z-10">
              <Sticker tone="ink" rotate={-2}>No size sold out right now?</Sticker>
              <h2 className="display mt-5 text-5xl sm:text-7xl">Try the demo store</h2>
              <p className="mt-4 max-w-lg text-lg leading-relaxed text-ink/80">
                A pretend shop with pretend kicks. Watch a sold-out size, flip it back in stock from the store-admin panel, and
                watch the alert land in seconds.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <LinkButton href="/demo-store" variant="primary" size="lg">
                  Open the demo store <ArrowRight className="size-5" aria-hidden />
                </LinkButton>
                {devToolsEnabled() ? (
                  <LinkButton href="/dev/outbox" variant="outline" size="lg">
                    See the outbox <ArrowUpRight className="size-5" aria-hidden />
                  </LinkButton>
                ) : null}
              </div>
            </div>
            <div className="relative mx-auto h-64 w-full max-w-sm sm:h-72" aria-hidden>
              {[
                { id: "retro-hi-marine", cls: "left-0 top-6 -rotate-[9deg]" },
                { id: "chai-chill-tee", cls: "right-0 top-0 rotate-[8deg]" },
                { id: "sunset-runner-2", cls: "left-1/2 top-16 -translate-x-1/2 -rotate-1 z-10" },
              ].map((p) => (
                <div key={p.id} className={`absolute w-44 overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-hard sm:w-52 ${p.cls}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/demo/${p.id}.svg`} alt="" className="aspect-square w-full" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ FAQ */}
      <section id="faq" className="mx-auto w-full max-w-3xl scroll-mt-20 px-4 pb-20 sm:px-6 sm:pb-28">
        <SectionLabel>FAQ</SectionLabel>
        <h2 className="display mt-3 text-5xl sm:text-6xl">Seedha jawab</h2>
        <div className="mt-8 divide-y-2 divide-ink border-y-2 border-ink">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-1 [&[open]_.faq-icon]:rotate-45">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg py-4 text-lg font-bold sm:text-xl">
                {f.q}
                <span className="faq-icon grid size-9 shrink-0 place-items-center rounded-full border-2 border-ink bg-card transition-transform duration-200 group-open:bg-volt">
                  <Plus className="size-5" aria-hidden />
                </span>
              </summary>
              <p className="max-w-2xl pb-5 text-[16px] leading-relaxed text-ink/75">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------ last CTA */}
      <section className="border-t-2 border-ink bg-card bg-dots">
        <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6 sm:py-20">
          <h2 className="display text-5xl sm:text-7xl">Your size is coming back.</h2>
          <p className="mt-3 text-lg text-ink/70">Be the first to know. Paste the link — that&apos;s it.</p>
          <PasteLinkForm className="mx-auto mt-8 max-w-xl text-left" size="md" />
        </div>
      </section>
    </>
  );
}
