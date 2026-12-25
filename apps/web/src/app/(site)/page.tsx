import { BellRing } from "lucide-react";
import { ALERT_COOLDOWN_MIN, WAITLIST_REFERRAL_BONUS } from "@aagaya/shared";
import { hasLiveCounters } from "@/components/landing/counter-rules";
import { Counters } from "@/components/landing/counters";
import { PhoneMockup } from "@/components/landing/phone-mockup";
import { container, DemoSection, Faq, HowItWorks, Marquee, SectionHead, StoresSection } from "@/components/landing/sections";
import { PasteLinkForm } from "@/components/paste-link-form";
import { LiveDot } from "@/components/ui/bits";
import { AttributionCapture, FinalCta, WaitlistPanel } from "@/components/waitlist/waitlist-panel";
import { demoProductUrl } from "@/lib/demo";
import { safely } from "@/lib/safe";
import { FALLBACK_STORES } from "@/lib/stores";
import { cn } from "@/lib/utils";
import { FOUNDING_PERKS } from "@/lib/waitlist-copy";
import { devToolsEnabled, launchMode, waitlistGoal } from "@/server/config";
import { getMyWaitlistEntry, getPublicStats, getWaitlistStats, listSupportedStores } from "@/server/data";

const ZERO_STATS = { productsTracked: 0, activeWatches: 0, restocksDetected: 0, alertsSent: 0 };

const OPEN_FAQ = [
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
    a: `No. You get one alert per restock for each size you're watching, and never more than one per size every ${ALERT_COOLDOWN_MIN} minutes, however often the store flips it in and out of stock. Missed it? The watch re-arms itself when the size sells out again. No promos, no daily digests, no selling your number. Pause or delete a watch any time.`,
  },
  {
    q: "Why do you need my phone number?",
    a: "It's your login (a one-time code, no password) and where WhatsApp alerts go. You can switch WhatsApp off and use Telegram, browser push or email instead.",
  },
];

function waitlistFaq(goal: number) {
  return [
    {
      q: "Why a waitlist?",
      a: "Because we'd rather launch right than launch fast. Every WhatsApp alert costs us money and every store needs careful, polite checking — the waitlist tells us how many of you want this and which stores to start with, so launch day just works. Meanwhile the demo store is fully working: try the whole thing today.",
    },
    {
      q: "Is it free?",
      a: "Yes, free for shoppers. When you tap “Buy” in an alert we send you to the store through an affiliate link, and the store may pay us a small commission. You pay exactly the store's price — never a rupee more. If we ever add a paid tier for the fastest alerts on hyped drops, the free plan stays free.",
    },
    {
      q: "What do founding members get?",
      a: (
        <>
          <p>The first {goal} people on the list are Founding Members:</p>
          <ul className="mt-3 space-y-2">
            {FOUNDING_PERKS.map((p) => (
              <li key={p.title} className="flex gap-2.5">
                <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-ink" aria-hidden />
                <span>
                  <b className="font-semibold text-ink">{p.title}.</b> {p.body}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3">Every friend who joins with your link moves you up {WAITLIST_REFERRAL_BONUS} spots.</p>
        </>
      ),
    },
    {
      q: "Which stores will work?",
      a: "Myntra, AJIO and the sneaker & streetwear stores listed above, on day one. Nike, Adidas, H&M and others are next — the survey after you join decides the order.",
    },
    {
      q: "How fast are the alerts?",
      a: "We check each listing every 1–5 minutes; the more people watching it, the more often we check. An alert usually lands within a few minutes of the restock. Hyped drops can still sell out in seconds, so keep notifications on.",
    },
    {
      q: "Will you spam me?",
      a: "No. Before launch you get exactly one WhatsApp: the day we go live. After that, one alert per restock for each size you watch. No promos, no daily digests, no selling your number.",
    },
  ];
}

export default async function HomePage() {
  const waitlist = launchMode() === "waitlist";
  const goal = waitlistGoal();
  const [apiStores, stats, wlStats, myEntry] = await Promise.all([
    safely("listSupportedStores", listSupportedStores, []),
    waitlist ? Promise.resolve(ZERO_STATS) : safely("getPublicStats", getPublicStats, ZERO_STATS),
    waitlist ? safely("getWaitlistStats", getWaitlistStats, null) : Promise.resolve(null),
    waitlist ? safely("getMyWaitlistEntry", getMyWaitlistEntry, null) : Promise.resolve(null),
  ]);
  // Until real store adapters are registered, show the stores we're launching with.
  const stores = apiStores.some((s) => s.adapter !== "demo") ? apiStores : FALLBACK_STORES;
  const realStoreCount = stores.filter((s) => s.adapter !== "demo").length;
  const devTools = devToolsEnabled();

  return (
    <>
      {waitlist ? <AttributionCapture /> : null}

      {/* ------------------------------------------------------------ hero */}
      <section className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-dots [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-48 -right-48 size-[640px] rounded-full bg-volt/30 blur-[120px] lg:-top-24 lg:right-[-8%]"
        />
        <div
          className={cn(
            container,
            "relative grid items-start gap-x-10 gap-y-12 pt-8 pb-16 sm:pt-14 md:grid-cols-[minmax(0,1fr)_240px] lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-x-16 lg:pt-10 lg:pb-20 xl:gap-x-24",
          )}
        >
          <div className="min-w-0">
            <span className="inline-flex h-8 items-center gap-2 rounded-full border border-line-strong bg-card/80 px-3 text-[13px] font-semibold backdrop-blur">
              <LiveDot pulse /> {waitlist ? `Pre-launch · Founding ${goal} open` : "Back-in-stock alerts · India"}
            </span>
            <h1 className="display mt-5 text-[52px] sm:text-[72px] md:text-[60px] lg:text-[88px] xl:text-[92px]">
              Size sold out?
              <br />
              <span className="relative inline-block whitespace-nowrap">
                <span aria-hidden className="absolute inset-x-[-0.06em] top-[0.14em] bottom-[0.02em] -rotate-[1.5deg] rounded-md bg-volt" />
                <span className="relative">Aa jayega.</span>
              </span>
            </h1>
            <p className="mt-5 max-w-[34em] text-[17px] leading-[26px] text-ink/70 sm:text-lg sm:leading-7">
              {waitlist ? (
                <>
                  Paste a <b className="font-semibold text-ink">Myntra</b>, <b className="font-semibold text-ink">AJIO</b> or sneaker-store link,
                  pick your size, and get a WhatsApp ping the second it restocks. Launching soon. Get in line.
                </>
              ) : (
                <>
                  Paste a <b className="font-semibold text-ink">Myntra</b>, <b className="font-semibold text-ink">AJIO</b> or sneaker-store link,
                  pick the sizes that are gone, and we&apos;ll WhatsApp you the second one restocks. Free. No app to install.
                </>
              )}
            </p>

            {waitlist ? (
              <WaitlistPanel initialEntry={myEntry} stats={wlStats} className="mt-7 max-w-[480px]" />
            ) : (
              <>
                <PasteLinkForm className="mt-8 max-w-xl" demoUrl={demoProductUrl()} />
                <p className="mt-5 flex items-center gap-2 text-sm text-muted">
                  <BellRing className="size-4" aria-hidden />
                  One ping per restock. No spam, pakka.
                </p>
              </>
            )}
          </div>
          {/* Same 300px device everywhere, scaled down on phones (~450px tall) and tablets. */}
          <div className="relative mx-auto h-[450px] w-[216px] md:mt-16 md:h-[500px] md:w-[240px] lg:mt-0 lg:h-auto lg:w-auto lg:pt-4">
            <div className="absolute top-0 left-1/2 w-[300px] origin-top -translate-x-1/2 scale-[0.72] md:scale-[0.8] lg:static lg:translate-x-0 lg:scale-100">
              <PhoneMockup />
            </div>
          </div>
        </div>
      </section>

      <Marquee />
      <HowItWorks />
      <DemoSection devTools={devTools} waitlist={waitlist} />
      <StoresSection stores={stores} waitlist={waitlist} />

      {!waitlist ? (
        <section data-surface="dark" className="bg-ink text-paper">
          <div className={cn(container, "py-16 sm:py-24")}>
            <SectionHead
              tone="dark"
              eyebrow={hasLiveCounters(stats) ? "Live from our servers" : "How the radar works"}
              title="The restock radar"
              lead="One check per listing serves every watcher of every size — so the more of us watch, the faster everyone hears."
            />
            <div className="mt-10">
              <Counters stats={stats} storeCount={realStoreCount} />
            </div>
          </div>
        </section>
      ) : null}

      <Faq items={waitlist ? waitlistFaq(goal) : OPEN_FAQ} />

      {/* ------------------------------------------------------------ last CTA */}
      <section className="border-t border-line bg-card">
        <div className={cn(container, "max-w-3xl py-16 text-center sm:py-24")}>
          <h2 className="display text-[40px] sm:text-[64px]">Your size is coming back.</h2>
          <p className="mx-auto mt-4 max-w-[30em] text-[17px] leading-[26px] text-muted">
            {waitlist ? "Be first in line when it does. One number, one WhatsApp at launch." : "Be the first to know. Paste the link — that's it."}
          </p>
          <div className="mt-8">
            {waitlist ? <FinalCta initialEntry={myEntry} /> : <PasteLinkForm className="mx-auto max-w-xl text-left" size="md" />}
          </div>
        </div>
      </section>
    </>
  );
}
