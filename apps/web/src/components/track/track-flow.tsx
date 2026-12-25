"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BellRing,
  IndianRupee,
  MessageCircle,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  TriangleAlert,
  Users,
} from "lucide-react";
import { formatPaise, maskPhone, productDisplayName, type WatchStatus } from "@aagaya/shared";
import { OtpLogin } from "@/components/auth/otp-login";
import { pushNudgeVisible, PushNudgeButton, TelegramNudgeButton, usePush } from "@/components/channels/channel-controls";
import { GuestButton, OrDivider } from "@/components/auth/guest-button";
import { PasteLinkForm } from "@/components/paste-link-form";
import { Price, ProductImage, StoreBadge } from "@/components/product-bits";
import { Badge, Chip, LiveDot } from "@/components/ui/bits";
import { AnchorButton, Button, LinkButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { api, ApiClientError, isApiError, keys } from "@/lib/api";
import { celebrate } from "@/lib/confetti";
import type { ProductDTO, StoreDTO, UserDTO, VariantDTO, WatchDTO } from "@/lib/contracts";
import { hostOf, LOADING_LINES, resolveErrorCopy } from "@/lib/copy";
import { useDevTools, useWaitlistMode } from "@/lib/app-config";
import { useChannels, useMe, useNow, useWatches } from "@/lib/hooks";
import { sizeList, sizePhrase, variantLabel } from "@/lib/product";
import { useOnLoggedIn } from "@/lib/session-client";
import { FALLBACK_STORES } from "@/lib/stores";
import { WaitlistOnlyView } from "@/components/waitlist/waitlist-only";
import { cn, plural, timeAgo } from "@/lib/utils";
import { isSoldOut, SizeGrid } from "./size-grid";

/* ------------------------------------------------------------------ loading */

function ResolveLoading({ url }: { url: string }) {
  const [line, setLine] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setLine((l) => Math.min(l + 1, LOADING_LINES.length - 1)), 1700);
    return () => clearInterval(t);
  }, []);
  const host = hostOf(url);
  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-6 sm:py-12 lg:px-8" aria-busy="true">
      <div className="grid gap-8 lg:grid-cols-[1fr_1.05fr] lg:gap-12">
        <div className="relative hidden aspect-square overflow-hidden rounded-3xl lg:block">
          <div className="skeleton absolute inset-0 rounded-none" />
          <div className="absolute inset-0 grid place-items-center">
            <motion.div
              className="grid size-20 place-items-center rounded-2xl bg-card text-ink shadow-e2"
              animate={{ y: [0, -6, 0] }}
              transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
            >
              <ShoppingBag className="size-9" strokeWidth={1.8} aria-hidden />
            </motion.div>
          </div>
        </div>
        <div>
          {host ? (
            <span className="inline-flex h-8 max-w-full items-center gap-2 rounded-full border border-line-strong bg-card px-3 text-[13px] font-semibold">
              <LiveDot pulse /> <span className="truncate">{host}</span>
            </span>
          ) : null}
          <div className="mt-5 h-[76px] sm:h-[100px]" role="status" aria-live="polite">
            <AnimatePresence mode="wait">
              <motion.p
                key={line}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -14 }}
                transition={{ duration: 0.25 }}
                className="display text-[36px] sm:text-5xl"
              >
                {LOADING_LINES[line]}
              </motion.p>
            </AnimatePresence>
          </div>
          <div className="mt-6 space-y-3">
            <div className="skeleton h-4 w-24" />
            <div className="skeleton h-7 w-4/5" />
            <div className="skeleton h-6 w-40" />
          </div>
          <div className="mt-8 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="skeleton h-16 rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ errors */

function ResolveError({ error, url, onRetry, retrying }: { error: unknown; url: string; onRetry: () => void; retrying: boolean }) {
  const code = error instanceof ApiClientError ? error.code : "INTERNAL";
  return <ResolveErrorRouter code={code} error={error} url={url} onRetry={onRetry} retrying={retrying} />;
}

/** Pre-launch, a real-store link (supported or not) becomes a waitlist sign-up, not an error. */
function ResolveErrorRouter(props: {
  code: ApiClientError["code"];
  error: unknown;
  url: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  const waitlist = useWaitlistMode();
  const { code, url } = props;
  if (code === "WAITLIST_ONLY" || (waitlist && code === "UNSUPPORTED_STORE")) return <WaitlistOnlyView url={url} />;
  return <ResolveErrorCard {...props} />;
}


function ResolveErrorCard({
  code,
  error,
  url,
  onRetry,
  retrying,
}: {
  code: ApiClientError["code"];
  error: unknown;
  url: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  const copy = resolveErrorCopy(code, url, error instanceof ApiClientError ? error.message : undefined);
  const { data } = useSWR<{ stores: StoreDTO[] }>(copy.stores ? "/api/stores" : null);
  const apiStores = data?.stores ?? [];
  const stores = apiStores.some((s) => s.adapter !== "demo")
    ? apiStores
    : [...FALLBACK_STORES.filter((s) => s.adapter !== "demo"), ...apiStores.filter((s) => s.adapter === "demo")];

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-6 sm:py-16">
      <div className="surface rounded-3xl p-6 sm:p-10">
        <div className="grid size-12 place-items-center rounded-2xl bg-hot-soft text-hot-ink">
          <TriangleAlert className="size-6" aria-hidden />
        </div>
        <h1 className="display mt-6 text-[36px] sm:text-5xl">{copy.title}</h1>
        <p className="mt-3 text-[17px] leading-[26px] text-ink/75">{copy.body}</p>
        <p className="mt-5 truncate rounded-xl bg-paper px-3 py-2 font-mono text-xs text-muted" title={url}>
          {url}
        </p>

        {copy.stores ? (
          <ul className="mt-6 flex flex-wrap gap-2">
            {stores.map((s) => (
              <li key={s.slug}>
                <StoreBadge store={s} />
              </li>
            ))}
          </ul>
        ) : null}

        {copy.retry ? (
          <div className="mt-8 flex flex-wrap gap-3">
            <Button variant="volt" size="lg" onClick={onRetry} loading={retrying}>
              <RefreshCw aria-hidden /> Try again
            </Button>
            <LinkButton href="/" variant="outline" size="lg">
              Paste another link
            </LinkButton>
          </div>
        ) : null}

        {copy.repaste ? (
          <div className="mt-8">
            <p className="mb-3 text-sm font-semibold">Try another link</p>
            <PasteLinkForm
              size="md"
              onResubmit={(next) => {
                // Same link again: a push to the URL we're on goes nowhere, so retry in place.
                if (next.trim() !== url.trim()) return false;
                onRetry();
                return true;
              }}
            />
          </div>
        ) : null}

        <p className="mt-8 border-t border-line pt-5 text-sm text-muted">
          Just exploring?{" "}
          <Link href="/demo-store" className="font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
            Try the demo store
          </Link>{" "}
          — it works end to end.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ success */

function demoIdFromUrl(url: string): string | null {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    return parts[0] === "demo-store" && parts[1] === "p" && parts[2] ? parts[2] : null;
  } catch {
    return null;
  }
}

function channelsFor(user: UserDTO | null) {
  if (!user) return ["In-app inbox"];
  const out: string[] = [];
  if (user.whatsappOptIn && user.phone) out.push(`WhatsApp (${maskPhone(user.phone)})`);
  if (user.telegramLinked) out.push(user.telegramUsername ? `Telegram (@${user.telegramUsername})` : "Telegram");
  if (user.pushSubscriptions > 0) out.push("Browser push");
  if (user.emailOptIn && user.email) out.push("Email");
  out.push("In-app inbox");
  return out;
}

function Success({ product, watches }: { product: ProductDTO; watches: WatchDTO[] }) {
  const { user } = useMe();
  const { data: channels } = useChannels();
  const push = usePush();
  const telegramOffer = !user?.isGuest && Boolean(channels?.telegram || channels?.telegramBotUsername) && !user?.telegramLinked;
  // Only offer "even faster" when there's a channel this browser can actually add.
  const showFaster = (pushNudgeVisible(push.state) && push.state !== "on") || telegramOffer;
  const demoId = product.store.adapter === "demo" ? demoIdFromUrl(product.url) : null;
  const via = channelsFor(user);
  const devTools = useDevTools();
  const name = productDisplayName(product.brand, product.title);

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-8 sm:px-6 sm:py-14">
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 22 }}
        className="relative overflow-hidden rounded-3xl border-2 border-ink bg-volt p-6 shadow-hard sm:p-9"
      >
        <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-3 text-[13px] font-semibold text-volt">
          <BellRing className="size-3.5" aria-hidden /> Watching
        </span>
        <h1 className="display mt-5 text-[44px] sm:text-[64px]" tabIndex={-1}>
          Done! Hum bata denge jab aa jaye.
        </h1>
        <p className="mt-4 text-[17px] leading-[26px] text-ink/80">
          We&apos;re watching <b>{watches.length === 1 ? sizePhrase(variantLabel(watches[0].variant, product.colorLabel)) : plural(watches.length, "size")}</b> of{" "}
          {name}. One ping the moment it&apos;s back — then you go cop. Miss it and we keep watching for the next restock.
        </p>

        <div className="mt-6 flex items-center gap-4 rounded-2xl bg-card p-3 shadow-e1">
          <ProductImage src={product.imageUrl} alt="" className="size-20 shrink-0 rounded-xl" imgClassName="object-contain" />
          <div className="min-w-0">
            <p className="line-clamp-2 font-semibold">{name}</p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {watches.map((w) => (
                <li key={w.id}>
                  <Badge tone="ink">{variantLabel(w.variant, product.colorLabel)}</Badge>
                </li>
              ))}
            </ul>
            {watches[0]?.maxPricePaise ? (
              <p className="mt-1.5 text-xs text-muted">Only if it&apos;s {formatPaise(watches[0].maxPricePaise)} or less</p>
            ) : null}
          </div>
        </div>

        <p className="mt-5 text-sm text-ink/75">
          <MessageCircle className="mr-1 inline size-4 align-[-3px]" aria-hidden />
          Alerts go to: {via.join(" · ")}
        </p>
      </motion.div>

      {showFaster ? (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          className="surface mt-4 rounded-2xl p-5 sm:p-6"
          aria-labelledby="faster-title"
        >
          <h2 id="faster-title" className="text-lg leading-6 font-semibold tracking-[-0.01em]">
            Want it even faster?
          </h2>
          <p className="mt-1 text-[15px] leading-[22px] text-muted">
            {user?.isGuest
              ? "Restocks sell out in minutes. Turn on browser alerts so the ping reaches you even with this tab closed."
              : "Restocks sell out in minutes. Add a second channel so you never miss the ping."}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <PushNudgeButton push={push} />
            {telegramOffer ? <TelegramNudgeButton /> : null}
          </div>
        </motion.section>
      ) : null}

      {demoId ? (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="mt-4 rounded-2xl bg-ink p-5 text-paper sm:p-6"
          data-surface="dark"
        >
          <p className="eyebrow flex items-center gap-2 !text-paper/55">
            <Sparkles className="size-3.5" aria-hidden /> Demo time
          </p>
          <h2 className="mt-2 text-lg leading-6 font-semibold tracking-[-0.01em]">Now restock it yourself</h2>
          <p className="mt-1 text-[15px] text-paper/65">
            Open the demo product, flip your size back in stock from the store-admin panel and watch the alert land.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <LinkButton href={`/demo-store/p/${demoId}`} variant="volt" className="border-volt shadow-[0_3px_0_0_#7fa81c]">
              Open store admin <ArrowRight aria-hidden />
            </LinkButton>
            {devTools ? (
              <LinkButton href="/dev/outbox" variant="dark-outline">
                Watch the outbox <ArrowUpRight className="size-4" aria-hidden />
              </LinkButton>
            ) : null}
          </div>
        </motion.section>
      ) : null}

      {/* One primary action: the demo's next step (store admin), otherwise the watchlist. */}
      {demoId ? (
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-1">
          <Link href="/dashboard" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
            See my watchlist <ArrowRight className="size-4" aria-hidden />
          </Link>
          <Link href="/demo-store" className="inline-flex min-h-11 items-center text-[15px] font-semibold text-muted hover:text-ink">
            Watch another demo product
          </Link>
        </div>
      ) : (
        <div className="mt-6 flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:gap-5">
          <LinkButton href="/dashboard" variant="primary" size="lg">
            See my watchlist <ArrowRight aria-hidden />
          </LinkButton>
          <Link href="/track" className="inline-flex min-h-11 items-center justify-center text-[15px] font-semibold text-muted hover:text-ink">
            Track another product
          </Link>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ main */

export function TrackFlow({ url, preselect }: { url: string; preselect?: number[] }) {
  const { user } = useMe();
  const { data: channelsData } = useChannels();
  const { mutate: globalMutate } = useSWRConfig();
  const onLoggedIn = useOnLoggedIn();
  const now = useNow();

  const { data, error, isLoading, isValidating, mutate } = useSWR(["resolve", url], () => api.resolve(url), {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  });
  const product = data?.product ?? null;

  // Sizes this user already watches: marked in the grid and not counted as strangers waiting.
  const { data: mine } = useWatches(Boolean(user));
  const watching = useMemo(() => {
    const m = new Map<number, WatchStatus>();
    if (!product) return m;
    for (const w of mine?.watches ?? []) {
      if (w.product.id === product.id && (w.status === "active" || w.status === "paused")) m.set(w.variant.id, w.status);
    }
    return m;
  }, [mine, product]);
  const ownActive = [...watching.values()].filter((st) => st === "active").length;
  const others = product ? Math.max(0, product.watcherCount - ownActive) : 0;

  const [picked, setPicked] = useState<Set<number> | null>(null);
  const [priceOn, setPriceOn] = useState(false);
  const [priceRupees, setPriceRupees] = useState("");
  const [loginOpen, setLoginOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<WatchDTO[] | null>(null);
  const [waitlistOnly, setWaitlistOnly] = useState(false);

  const priceTargetPaise = priceOn && priceRupees ? Math.round(Number(priceRupees) * 100) || null : null;
  const currentPrice = product?.pricePaise ?? null;
  const priceBelowCurrent = priceTargetPaise !== null && currentPrice !== null && priceTargetPaise < currentPrice;

  const watchable = (v: VariantDTO) =>
    isSoldOut(v) || (priceTargetPaise !== null && (v.pricePaise ?? currentPrice ?? 0) > priceTargetPaise);

  // Until the user taps something, pre-select sizes from ?variants= (e.g. coming from a product page).
  const selected = useMemo(() => {
    if (picked) return picked;
    if (!product || !preselect?.length) return new Set<number>();
    return new Set(product.variants.filter((v) => isSoldOut(v) && preselect.includes(v.id)).map((v) => v.id));
  }, [picked, product, preselect]);
  const label = (v: VariantDTO) => variantLabel(v, product?.colorLabel ?? null);

  const effective = product ? product.variants.filter((v) => selected.has(v.id) && watchable(v)) : [];
  const inStock = product ? product.variants.filter((v) => !isSoldOut(v)) : [];
  const allInStock = product ? product.variants.length > 0 && inStock.length === product.variants.length : false;

  const toggle = (v: VariantDTO) => {
    const next = new Set(selected);
    if (next.has(v.id)) next.delete(v.id);
    else next.add(v.id);
    setPicked(next);
  };

  const createWatches = async () => {
    if (!product || effective.length === 0) return;
    setSubmitting(true);
    try {
      const res = await api.createWatches({
        productId: product.id,
        variantIds: effective.map((v) => v.id),
        maxPricePaise: priceTargetPaise,
      });
      setCreated(res.watches);
      void globalMutate(keys.watches);
      window.scrollTo({ top: 0, behavior: "smooth" });
      void celebrate();
    } catch (err) {
      if (isApiError(err, "UNAUTHORIZED")) {
        setLoginOpen(true);
      } else if (isApiError(err, "WAITLIST_ONLY")) {
        setWaitlistOnly(true);
      } else if (isApiError(err, "NOT_WATCHABLE")) {
        toast("Arre! One of those sizes just came back in stock", {
          description: "Grab it now — we've refreshed the sizes.",
          action: { label: "Buy now", onClick: () => window.open(product.buyUrl, "_blank", "noopener") },
          duration: 10_000,
        });
        setPicked(null);
        void mutate();
      } else if (isApiError(err, "RATE_LIMITED")) {
        toast.error("Too many requests — give it a few seconds.");
      } else {
        toast.error("Couldn't save your watch", { description: err instanceof Error ? err.message : undefined });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const onNotify = () => {
    if (effective.length === 0) {
      toast("Pick at least one size first 👟");
      return;
    }
    if (!user) {
      setLoginOpen(true);
      return;
    }
    void createWatches();
  };

  const isDemo = product?.store.adapter === "demo";
  const guestFirst = isDemo && channelsData?.otp === false;
  const afterOtp = async (u: UserDTO) => {
    await onLoggedIn(u);
    setLoginOpen(false);
    toast(`Welcome${u.name ? `, ${u.name}` : ""}! 👋`);
    await createWatches();
  };
  const afterGuest = async () => {
    setLoginOpen(false);
    toast("You're in as a guest 👋");
    await createWatches();
  };

  if (isLoading && !product) return <ResolveLoading url={url} />;
  if (error && !product) return <ResolveError error={error} url={url} onRetry={() => void mutate()} retrying={isValidating} />;
  if (!product) return <ResolveLoading url={url} />;
  if (created) return <Success product={product} watches={created} />;
  if (waitlistOnly) return <WaitlistOnlyView url={url} />;

  const ctaLabel =
    effective.length === 0
      ? "Pick a size"
      : effective.length === 1
        ? `Notify me · ${sizeList([label(effective[0])])}`
        : `Notify me · ${effective.length} sizes`;

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pt-5 pb-32 sm:px-6 sm:pt-8 lg:px-8 lg:pb-16">
      <Link href="/" className="inline-flex items-center gap-1.5 rounded-lg py-1 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Paste another link
      </Link>

      <div className="mt-4 grid gap-7 lg:grid-cols-[1fr_1.05fr] lg:gap-12">
        {/* image (desktop) */}
        <div className="hidden lg:sticky lg:top-24 lg:block lg:self-start">
          <div className="relative">
            <ProductImage
              src={product.imageUrl}
              alt={product.title}
              eager
              className="surface aspect-square rounded-3xl"
              imgClassName="object-contain bg-card"
            />
            <div className="absolute top-4 left-4">
              <StoreBadge store={product.store} />
            </div>
            {others > 0 ? (
              <div className="absolute right-4 bottom-4">
                <Badge tone="ink" className="h-7 px-2.5 text-[13px]">
                  <Users aria-hidden /> {ownActive ? plural(others, "other person", "other people") : plural(others, "person", "people")} watching
                </Badge>
              </div>
            ) : null}
          </div>
        </div>

        {/* details */}
        <div>
          {/* compact header (phones): sizes stay above the fold */}
          <div className="flex items-start gap-4 lg:hidden">
            <ProductImage
              src={product.imageUrl}
              alt={product.title}
              eager
              className="size-28 shrink-0 rounded-2xl border border-line"
              imgClassName="object-contain bg-card"
            />
            <div className="min-w-0 pt-0.5">
              <StoreBadge store={product.store} size="xs" />
              <h1 className="mt-2 text-xl leading-6 font-semibold tracking-[-0.015em]">{product.title}</h1>
              <p className="mt-0.5 truncate text-sm text-muted">
                {[product.brand, product.colorLabel].filter(Boolean).join(" · ")}
              </p>
              <Price pricePaise={product.pricePaise} mrpPaise={product.mrpPaise} size="sm" className="mt-1.5" />
            </div>
          </div>
          <div className="hidden lg:block">
            {product.brand ? (
              <p className="eyebrow">{product.brand}</p>
            ) : null}
            <h1 className="mt-2 text-[40px] leading-[44px] font-semibold tracking-[-0.025em]">{product.title}</h1>
            {product.colorLabel ? <p className="mt-1.5 text-[15px] text-muted">{product.colorLabel}</p> : null}
            <Price pricePaise={product.pricePaise} mrpPaise={product.mrpPaise} size="lg" className="mt-4" />
          </div>
          <p className="mt-3 flex items-center gap-2 text-xs text-muted">
            <LiveDot tone="mint" />
            {product.lastCheckedAt ? `Checked ${timeAgo(product.lastCheckedAt, now)}` : "Fresh from the store"}
            {others > 0 ? (
              <span className="lg:hidden">
                · {ownActive ? plural(others, "other person", "other people") : plural(others, "person", "people")} watching
              </span>
            ) : null}
          </p>

          {product.status !== "active" ? (
            <div className="mt-5 flex gap-3 rounded-2xl bg-hot-soft p-4 text-sm text-ink" role="status">
              <TriangleAlert className="size-5 shrink-0 text-hot-ink" aria-hidden />
              <p>
                {product.status === "blocked"
                  ? "This store is blocking our checks right now, so alerts may be a little late. We keep retrying."
                  : product.status === "not_found"
                    ? "The store says this listing is gone. You can still watch it in case it comes back."
                    : "We had trouble reading this listing recently. We'll keep checking."}
              </p>
            </div>
          ) : null}

          <section className="mt-6 lg:mt-8" aria-labelledby="sizes-title">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 id="sizes-title" className="text-[22px] leading-7 font-semibold tracking-[-0.02em]">
                  {allInStock ? "Sab in stock hai!" : "Which sizes?"}
                </h2>
                <p className="mt-1 text-sm leading-5 text-muted">
                  {allInStock
                    ? "Every size is available right now. Set a price target below to get a price-drop alert instead."
                    : "Tap the sold-out sizes you need. We'll ping you when any of them is back."}
                </p>
              </div>
            </div>

            <SizeGrid
              className="mt-5"
              listClassName={cn(product.variants.length > 6 && "sm:grid-cols-4")}
              variants={product.variants}
              selected={selected}
              onToggle={toggle}
              inStockSelectable={priceBelowCurrent}
              watching={watching}
            />
            {watching.size > 0 ? (
              <p className="mt-3 text-sm text-muted">
                <BellRing className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
                You&apos;re already watching{" "}
                {sizeList(product.variants.filter((v) => watching.has(v.id)).map(label)).replace(/^Size/, "size")}.{" "}
                <Link href="/dashboard" className="font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
                  Manage in your watchlist
                </Link>
              </p>
            ) : null}

            {inStock.length > 0 && !allInStock ? (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-mint-soft/70 p-2.5 pl-4">
                <p className="text-sm">
                  <span className="font-bold text-mint-ink">Available now:</span>{" "}
                  {inStock.map(label).join(", ")}
                </p>
                <AnchorButton href={product.buyUrl} target="_blank" rel="noopener" variant="outline" size="sm">
                  Buy now <ArrowUpRight aria-hidden />
                </AnchorButton>
              </div>
            ) : null}
            {allInStock ? (
              <AnchorButton href={product.buyUrl} target="_blank" rel="noopener" variant="volt" size="lg" className="mt-5 w-full">
                <ShoppingBag aria-hidden /> Buy on {product.store.name}
              </AnchorButton>
            ) : null}
          </section>

          {/* price target */}
          <section className="surface mt-6 rounded-2xl p-4 sm:p-5" aria-labelledby="price-title">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 id="price-title" className="text-[15px] font-semibold">
                  Only alert me under a price
                </h3>
                <p className="text-sm text-muted">Optional. Skip it and we alert on any restock.</p>
              </div>
              <Switch label="Set a price target" checked={priceOn} onChange={setPriceOn} />
            </div>
            <AnimatePresence initial={false}>
              {priceOn ? (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="pt-4">
                    <label htmlFor="price-target" className="sr-only">
                      Maximum price in rupees
                    </label>
                    <div className="flex h-12 items-center rounded-xl border border-line-strong bg-card transition-[border-color,box-shadow] hover:border-ink/40 focus-within:border-ink focus-within:shadow-[0_0_0_4px_rgb(198_255_61/0.55)]">
                      <IndianRupee className="ml-3 size-[18px] text-faint" aria-hidden />
                      <input
                        id="price-target"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        placeholder={currentPrice ? String(Math.round((currentPrice * 0.8) / 100)) : "1999"}
                        value={priceRupees}
                        onChange={(e) => setPriceRupees(e.target.value.replace(/[^\d]/g, "").slice(0, 7))}
                        className="h-full min-w-0 flex-1 bg-transparent px-2 text-[17px] font-semibold tabular-nums outline-none focus:outline-none"
                      />
                    </div>
                    {currentPrice ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {[10, 20, 30].map((pct) => {
                          const v = Math.round((currentPrice * (1 - pct / 100)) / 100);
                          return (
                            <Chip key={pct} size="sm" pressed={priceRupees === String(v)} onClick={() => setPriceRupees(String(v))}>
                              −{pct}% · {formatPaise(v * 100)}
                            </Chip>
                          );
                        })}
                      </div>
                    ) : null}
                    <p className="mt-3 text-sm text-muted">
                      {priceTargetPaise === null
                        ? "We'll only ping you if the price is at or below this."
                        : priceBelowCurrent
                          ? "Below today's price — in-stock sizes can be watched for a price drop too."
                          : "That's at or above today's price, so we'll alert on restock as usual."}
                    </p>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </section>

          {/* desktop CTA */}
          <div className="mt-6 hidden lg:block">
            <Button variant="volt" size="xl" className="w-full" onClick={onNotify} loading={submitting} disabled={effective.length === 0}>
              <BellRing aria-hidden /> {ctaLabel}
            </Button>
            <p className="mt-3 text-center text-sm text-muted">
              {user ? (
                <>
                  Alerts go to {channelsFor(user).slice(0, 2).join(" + ")}.{" "}
                  <Link href="/dashboard/settings" className="font-medium text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
                    Change
                  </Link>
                </>
              ) : (
                "Free. You'll log in with a WhatsApp code — takes 20 seconds."
              )}
            </p>
          </div>
        </div>
      </div>

      {/* mobile sticky CTA */}
      <div data-sticky-cta className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/90 px-5 pt-3 pb-safe shadow-[0_-8px_24px_-12px_rgb(18_18_16/0.18)] backdrop-blur-md lg:hidden">
        <Button variant="volt" size="lg" className="w-full" onClick={onNotify} loading={submitting} disabled={effective.length === 0}>
          <BellRing aria-hidden /> {ctaLabel}
        </Button>
      </div>

      <Sheet
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        title="Ek last step"
        description={
          guestFirst
            ? "Try it as a guest: alerts land in your AaGaya inbox and as browser pop-ups."
            : "Log in with your WhatsApp number so we know where to send the alert."
        }
      >
        {guestFirst ? (
          <div>
            <GuestButton size="xl" className="w-full" onDone={afterGuest}>
              Continue as guest <ArrowRight aria-hidden />
            </GuestButton>
            <p className="mt-3 text-center text-[13px] leading-[18px] text-muted">
              WhatsApp alerts open at launch.{" "}
              <Link href="/#join" className="font-semibold text-ink underline decoration-ink/25 underline-offset-4">
                Join the waitlist
              </Link>{" "}
              to be first.
            </p>
            <details className="group mt-5 border-t border-line pt-3">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
                Have a login code? Log in with your number
              </summary>
              <div className="pt-3">
                <OtpLogin onSuccess={afterOtp} />
              </div>
            </details>
          </div>
        ) : (
          <>
            <OtpLogin onSuccess={afterOtp} />
            {isDemo ? (
              <>
                <OrDivider className="my-5" />
                <GuestButton variant="outline" size="lg" className="w-full" onDone={afterGuest} />
                <p className="mt-2 text-center text-[12px] leading-4 text-faint">Demo store only. Alerts in-app and as browser push.</p>
              </>
            ) : null}
          </>
        )}
      </Sheet>
    </div>
  );
}
