"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import {
  ArrowUpRight,
  BellRing,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Mail,
  MessageCircle,
  Pause,
  Play,
  Send,
  ShoppingBag,
  Store,
} from "lucide-react";
import { maskPhone } from "@aagaya/shared";
import type { NotificationChannel } from "@aagaya/shared";
import { isApiError, keys } from "@/lib/api";
import type { OutboxItemDTO } from "@/lib/contracts";
import { useNow } from "@/lib/hooks";
import { channelLabel, cn, formatDateTime, formatTime, timeAgo } from "@/lib/utils";
import { LogoMark } from "@/components/brand/logo";
import { InboxItem } from "@/components/inbox";
import { LiveDot } from "@/components/ui/bits";
import { Button, LinkButton } from "@/components/ui/button";

const CHANNELS: { id: NotificationChannel | "all"; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "all", label: "All", icon: Inbox },
  { id: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  { id: "telegram", label: "Telegram", icon: Send },
  { id: "webpush", label: "Push", icon: BellRing },
  { id: "email", label: "Email", icon: Mail },
  { id: "inapp", label: "In-app", icon: Inbox },
];

const CHANNEL_TONE: Record<NotificationChannel, string> = {
  whatsapp: "bg-wa text-white",
  telegram: "bg-sky text-white",
  webpush: "bg-volt text-ink",
  email: "bg-ink text-paper",
  inapp: "bg-paper-2 text-ink",
};

function Img({ src, className }: { src: string | null; className?: string }) {
  if (!src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" className={cn("w-full object-cover", className)} />;
}

function WhatsAppPreview({ n }: { n: OutboxItemDTO }) {
  const time = formatTime(n.sentAt ?? n.createdAt);
  return (
    <div className="overflow-hidden rounded-2xl border-2 border-ink">
      <div className="flex items-center gap-2.5 bg-[#0b5f54] px-3 py-2.5 text-white">
        <ChevronLeft className="size-4 opacity-80" aria-hidden />
        <span className="grid size-8 place-items-center rounded-full bg-paper">
          <LogoMark className="size-6" />
        </span>
        <span className="min-w-0 leading-tight">
          <span className="block text-sm font-semibold">AaGaya</span>
          <span className="block truncate text-[11px] text-white/70">to {n.userPhone ? maskPhone(n.userPhone) : "unknown"}</span>
        </span>
      </div>
      <div className="bg-[#efe7dd] p-3">
        <div className="max-w-[92%] overflow-hidden rounded-xl rounded-tl-sm bg-white shadow-sm sm:max-w-sm">
          {n.imageUrl ? (
            <div className="p-1">
              <Img src={n.imageUrl} className="aspect-[16/10] rounded-lg bg-paper-2" />
            </div>
          ) : null}
          <div className="px-2.5 pt-1.5 pb-1 text-[14px] leading-snug text-ink">
            <p className="font-bold">{n.title}</p>
            <p className="mt-0.5 whitespace-pre-line">{n.body}</p>
            <span className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-ink/45">
              {time} <CheckCheck className={cn("size-3.5", n.status === "sent" ? "text-sky" : "text-ink/30")} aria-hidden />
            </span>
          </div>
          {n.url ? (
            <a
              href={n.url}
              target="_blank"
              rel="noopener"
              className="flex items-center justify-center gap-1.5 border-t border-ink/10 py-2 text-[14px] font-semibold text-[#027eb5] hover:bg-[#f5f9fb]"
            >
              <ShoppingBag className="size-4" aria-hidden /> Buy now
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function TelegramPreview({ n }: { n: OutboxItemDTO }) {
  return (
    <div className="overflow-hidden rounded-2xl border-2 border-ink bg-gradient-to-br from-[#a7c7a0] via-[#c7d9a6] to-[#88b7a8] p-3">
      <div className="max-w-[92%] overflow-hidden rounded-2xl rounded-bl-md bg-white shadow-sm sm:max-w-sm">
        {n.imageUrl ? <Img src={n.imageUrl} className="aspect-[16/10] bg-paper-2" /> : null}
        <div className="px-3 pt-2 pb-1.5 text-[14px] leading-snug text-ink">
          <p className="text-[13px] font-semibold text-[#3390ec]">AaGaya Bot</p>
          <p className="mt-0.5 font-bold">{n.title}</p>
          <p className="mt-0.5 whitespace-pre-line">{n.body}</p>
          <p className="mt-0.5 text-right text-[11px] text-ink/45">{formatTime(n.sentAt ?? n.createdAt)}</p>
        </div>
      </div>
      {n.url ? (
        <a
          href={n.url}
          target="_blank"
          rel="noopener"
          className="mt-1 flex max-w-[92%] items-center justify-center gap-1.5 rounded-xl bg-black/25 py-2 text-[14px] font-semibold text-white backdrop-blur hover:bg-black/35 sm:max-w-sm"
        >
          🛒 Buy now <ArrowUpRight className="size-3.5" aria-hidden />
        </a>
      ) : null}
    </div>
  );
}

function PushPreview({ n }: { n: OutboxItemDTO }) {
  return (
    <div className="rounded-2xl border-2 border-ink bg-[linear-gradient(135deg,#2b2a26,#121210)] p-3 sm:p-4">
      <a
        href={n.url ?? undefined}
        target="_blank"
        rel="noopener"
        className="block max-w-md rounded-2xl bg-white/90 p-3 shadow-[0_12px_30px_-12px_rgba(0,0,0,0.6)] backdrop-blur-xl transition hover:bg-white"
      >
        <div className="flex items-center gap-2 text-[11px] font-medium text-ink/55">
          <LogoMark className="size-4" />
          <span>AaGaya</span>
          <span aria-hidden>·</span>
          <span>web push</span>
          <span className="ml-auto">{formatTime(n.sentAt ?? n.createdAt)}</span>
        </div>
        <div className="mt-1.5 flex gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold text-ink">{n.title}</p>
            <p className="mt-0.5 line-clamp-3 text-[13px] text-ink/75">{n.body}</p>
          </div>
          {n.imageUrl ? <Img src={n.imageUrl} className="size-14 shrink-0 rounded-lg bg-paper-2" /> : null}
        </div>
      </a>
    </div>
  );
}

function EmailPreview({ n }: { n: OutboxItemDTO }) {
  return (
    <div className="overflow-hidden rounded-2xl border-2 border-ink bg-card">
      <div className="space-y-0.5 border-b-2 border-ink/10 bg-paper px-4 py-3 text-[13px]">
        <p>
          <span className="text-muted">From</span> <b>AaGaya</b> <span className="text-muted">&lt;alerts@aagaya.in&gt;</span>
        </p>
        <p>
          <span className="text-muted">To</span> {n.userPhone ? `user ${maskPhone(n.userPhone)}` : "subscriber"}
        </p>
        <p className="text-[15px] font-bold">{n.title}</p>
      </div>
      <div className="p-4">
        <div className="mx-auto max-w-sm text-center">
          <span className="display text-2xl">Aa gaya!</span>
          {n.imageUrl ? <Img src={n.imageUrl} className="mt-3 aspect-[16/10] rounded-xl border-2 border-ink bg-paper-2" /> : null}
          <p className="mt-3 text-[14px] leading-relaxed text-ink/80">{n.body}</p>
          {n.url ? (
            <a
              href={n.url}
              target="_blank"
              rel="noopener"
              className="mt-4 inline-flex rounded-xl border-2 border-ink bg-volt px-5 py-2.5 text-sm font-bold shadow-hard-sm"
            >
              Buy now →
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: OutboxItemDTO["status"] }) {
  const tone =
    status === "sent"
      ? "bg-mint-soft text-mint-ink border-mint/50"
      : status === "failed"
        ? "bg-hot-soft text-hot-ink border-hot/50"
        : status === "pending"
          ? "bg-[#fff4d1] text-[#8a5a00] border-[#e8a317]/50"
          : "bg-paper-2 text-muted border-ink/15";
  return <span className={cn("rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium tracking-wider uppercase", tone)}>{status}</span>;
}

function OutboxRow({ n, now, isNew }: { n: OutboxItemDTO; now: number; isNew: boolean }) {
  const Icon = CHANNELS.find((c) => c.id === n.channel)?.icon ?? Inbox;
  return (
    <motion.li
      layout
      initial={isNew ? { opacity: 0, y: -18, scale: 0.97 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      className={cn(
        "grid gap-4 rounded-[28px] border-2 bg-card p-4 sm:grid-cols-[220px_1fr] sm:p-5",
        isNew ? "border-ink shadow-hard-volt ring-2 ring-ink" : "border-ink/15",
      )}
    >
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <span className={cn("grid size-9 place-items-center rounded-xl border-2 border-ink", CHANNEL_TONE[n.channel])}>
            <Icon className="size-4" aria-hidden />
          </span>
          <div className="leading-tight">
            <p className="font-bold">{channelLabel(n.channel)}</p>
            <p className="font-mono text-[11px] text-muted">#{n.id}</p>
          </div>
          {isNew ? (
            <span className="ml-auto rounded-md border-2 border-ink bg-volt px-1.5 text-[10px] font-black tracking-wider uppercase sm:ml-2">new</span>
          ) : null}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted">Status</dt>
          <dd>
            <StatusPill status={n.status} />
          </dd>
          <dt className="text-muted">Provider</dt>
          <dd className="truncate font-mono">{n.provider ?? "—"}</dd>
          <dt className="text-muted">To</dt>
          <dd className="font-mono">{n.userPhone ? maskPhone(n.userPhone) : "—"}</dd>
          <dt className="text-muted">When</dt>
          <dd title={formatDateTime(n.createdAt)}>{timeAgo(n.sentAt ?? n.createdAt, now)}</dd>
          {n.attempts > 1 ? (
            <>
              <dt className="text-muted">Attempts</dt>
              <dd className="font-mono">{n.attempts}</dd>
            </>
          ) : null}
        </dl>
        {n.error ? <p className="rounded-lg bg-hot-soft px-2.5 py-1.5 font-mono text-[11px] break-words text-hot-ink">{n.error}</p> : null}
      </div>
      <div className="min-w-0">
        {n.channel === "whatsapp" ? (
          <WhatsAppPreview n={n} />
        ) : n.channel === "telegram" ? (
          <TelegramPreview n={n} />
        ) : n.channel === "webpush" ? (
          <PushPreview n={n} />
        ) : n.channel === "email" ? (
          <EmailPreview n={n} />
        ) : (
          <InboxItem n={n} now={now} className="max-w-md" />
        )}
      </div>
    </motion.li>
  );
}

/** Filter chips. On narrow screens they scroll sideways; edge fades show there's more. */
function ChannelChips({
  filter,
  setFilter,
  counts,
}: {
  filter: NotificationChannel | "all";
  setFilter: (f: NotificationChannel | "all") => void;
  counts: Record<string, number>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  return (
    <div className="relative -mx-4 mt-8 sm:mx-0">
      <div
        ref={ref}
        onScroll={measure}
        className="no-scrollbar flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 sm:px-0"
        role="tablist"
        aria-label="Filter by channel"
      >
        {CHANNELS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            onClick={(e) => {
              setFilter(id);
              e.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
            }}
            className={cn(
              "inline-flex h-11 shrink-0 snap-start items-center gap-1.5 rounded-full border-2 px-3.5 text-sm font-semibold transition",
              filter === id ? "border-ink bg-ink text-paper" : "border-ink/15 bg-card hover:border-ink",
            )}
          >
            <Icon className="size-4" aria-hidden /> {label}
            <span className={cn("font-mono text-xs", filter === id ? "text-volt" : "text-muted")}>{counts[id] ?? 0}</span>
          </button>
        ))}
      </div>
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-paper to-transparent transition-opacity",
          edges.left ? "opacity-100" : "opacity-0",
        )}
      />
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 right-0 flex w-12 items-center justify-end bg-gradient-to-l from-paper via-paper/80 to-transparent pr-1 transition-opacity",
          edges.right ? "opacity-100" : "opacity-0",
        )}
      >
        <ChevronRight className="size-4 text-muted" />
      </span>
    </div>
  );
}

export function Outbox() {
  const now = useNow(5000);
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState<NotificationChannel | "all">("all");
  const { data, error, isLoading } = useSWR<{ items: OutboxItemDTO[] }>(keys.outbox, {
    refreshInterval: paused ? 0 : 2500,
    refreshWhenHidden: false,
    revalidateOnFocus: true,
  });
  // Items present at first load aren't "new"; anything that shows up later gets the highlight.
  const [baseline, setBaseline] = useState<number | null>(null);
  const items = useMemo(() => data?.items ?? [], [data]);
  if (data && baseline === null) setBaseline(items.reduce((m, n) => Math.max(m, n.id), 0));
  const maxSeen = baseline ?? Infinity;

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length };
    for (const n of items) c[n.channel] = (c[n.channel] ?? 0) + 1;
    return c;
  }, [items]);
  const shown = filter === "all" ? items : items.filter((n) => n.channel === filter);

  const notAvailable = isApiError(error, "NOT_FOUND");

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-card px-3 py-1 text-[13px] font-semibold">
            {paused ? <span className="size-2.5 rounded-full bg-faint" aria-hidden /> : <LiveDot />}
            {paused ? "Paused" : "Live · every 2.5s"}
          </p>
          <h1 className="display mt-4 text-6xl sm:text-7xl">Dev outbox</h1>
          <p className="mt-2 max-w-2xl text-ink/70">
            Every message AaGaya &ldquo;sent&rdquo;, rendered the way each channel would show it. Channels without real
            credentials land here instead of being delivered — perfect for demos.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="outline" onClick={() => setPaused((p) => !p)} aria-pressed={paused}>
            {paused ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
            {paused ? "Resume" : "Pause"}
          </Button>
          <LinkButton href="/demo-store" variant="volt">
            <Store className="size-4" aria-hidden /> Demo store
          </LinkButton>
        </div>
      </div>

      <ChannelChips filter={filter} setFilter={setFilter} counts={counts} />

      <div className="mt-6">
        {notAvailable ? (
          <div className="rounded-[28px] border-2 border-ink bg-card p-8 text-center">
            <p className="display text-4xl">Outbox is dev-only</p>
            <p className="mt-2 text-muted">Dev tools are off on this server, so there&apos;s no outbox to show.</p>
          </div>
        ) : isLoading ? (
          <ul className="space-y-4" aria-busy>
            {[0, 1, 2].map((i) => (
              <li key={i} className="skeleton h-48 rounded-[28px]" />
            ))}
          </ul>
        ) : error && !data ? (
          <div className="rounded-[28px] border-2 border-ink bg-card p-8 text-center">
            <p className="display text-4xl">Outbox unreachable</p>
            <p className="mt-2 text-muted">Couldn&apos;t load messages. We&apos;ll keep retrying.</p>
          </div>
        ) : shown.length === 0 ? (
          <div className="rounded-[32px] border-2 border-dashed border-ink/40 bg-card px-6 py-12 text-center">
            <div className="mx-auto grid size-16 -rotate-6 place-items-center rounded-2xl border-2 border-ink bg-volt shadow-hard">
              <Send className="size-7" aria-hidden />
            </div>
            <h2 className="display mt-6 text-4xl sm:text-5xl">{filter === "all" ? "Nothing sent yet" : "Nothing on this channel yet"}</h2>
            <ol className="mx-auto mt-5 max-w-md space-y-2 text-left text-[15px] text-ink/75">
              <li>
                <b className="text-ink">1.</b> Open the{" "}
                <Link href="/demo-store" className="font-semibold text-ink underline decoration-volt decoration-[3px] underline-offset-4">
                  demo store
                </Link>{" "}
                and track a sold-out size.
              </li>
              <li>
                <b className="text-ink">2.</b> In <b className="text-ink">Store admin</b>, flip that size back in stock.
              </li>
              <li>
                <b className="text-ink">3.</b> Keep this tab open — the alert drops in here within seconds.
              </li>
            </ol>
          </div>
        ) : (
          <ul className="space-y-4">
            <AnimatePresence initial={false}>
              {shown.map((n) => (
                <OutboxRow key={n.id} n={n} now={now} isNew={n.id > maxSeen} />
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </div>
  );
}
