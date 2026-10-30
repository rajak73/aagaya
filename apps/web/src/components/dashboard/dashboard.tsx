"use client";

import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { BellRing, CheckCheck, Plus, RefreshCw, Settings, Sparkles, X } from "lucide-react";
import { api, isApiError } from "@/lib/api";
import type { UpdateWatchBody, WatchDTO } from "@/lib/contracts";
import { productDisplayName } from "@aagaya/shared";
import { useMe, useNotifications, useNow, useStoredFlag, useWatches } from "@/lib/hooks";
import { sizePhrase, sizePhraseStart } from "@/lib/product";
import { plural } from "@/lib/utils";
import { PushNudgeButton, usePush } from "@/components/channels/channel-controls";
import { InboxItem } from "@/components/inbox";
import { PasteLinkForm } from "@/components/paste-link-form";
import { SectionLabel, Skeleton } from "@/components/ui/bits";
import { Button, LinkButton } from "@/components/ui/button";
import { WatchCard } from "./watch-card";

type WatchesData = { watches: WatchDTO[] };

function EmptyWatchlist({ demoUrl }: { demoUrl: string }) {
  return (
    <div className="rounded-[32px] border-2 border-dashed border-ink/40 bg-card px-5 py-10 text-center sm:px-10 sm:py-14">
      <svg viewBox="0 0 160 120" className="mx-auto h-28 w-auto" aria-hidden>
        <ellipse cx="80" cy="108" rx="60" ry="6" fill="#121210" opacity=".1" />
        <path d="M24 48h112v52a6 6 0 0 1-6 6H30a6 6 0 0 1-6-6z" fill="#ebe6d7" stroke="#121210" strokeWidth="4" strokeLinejoin="round" />
        <path d="M24 48l14-22h84l14 22z" fill="#fffdf7" stroke="#121210" strokeWidth="4" strokeLinejoin="round" />
        <path d="M60 70h40" stroke="#121210" strokeWidth="4" strokeLinecap="round" />
        <rect x="56" y="62" width="48" height="16" rx="4" fill="#c6ff3d" stroke="#121210" strokeWidth="4" />
        <path d="M120 14l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#121210" />
        <circle cx="34" cy="16" r="5" fill="#ff5a36" stroke="#121210" strokeWidth="3" />
      </svg>
      <h2 className="display mt-6 text-[40px] sm:text-5xl">Shoebox khaali hai</h2>
      <p className="mx-auto mt-2 max-w-md text-[15px] text-muted">
        You&apos;re not watching anything yet. Something sold out in your size? Paste the link and we&apos;ll keep an eye on it.
      </p>
      <PasteLinkForm className="mx-auto mt-7 max-w-lg text-left" size="md" demoUrl={demoUrl} />
      <p className="mt-6 text-sm text-muted">
        Or{" "}
        <Link href="/demo-store" className="font-semibold text-ink underline decoration-volt decoration-[3px] underline-offset-4">
          try the demo store
        </Link>{" "}
        and trigger a restock yourself.
      </p>
    </div>
  );
}

function Group({
  title,
  hint,
  items,
  children,
  id,
}: {
  title: React.ReactNode;
  hint?: string;
  items: number;
  children: React.ReactNode;
  id: string;
}) {
  if (items === 0) return null;
  return (
    <section aria-labelledby={id} className="mt-10 first:mt-0">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 id={id} className="display text-[34px] sm:text-4xl">
          {title} <span className="align-super font-mono text-sm text-muted">{items}</span>
        </h2>
        {hint ? <p className="hidden text-sm text-muted sm:block">{hint}</p> : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function InboxPanel() {
  const now = useNow();
  const { data, error, isLoading, mutate } = useNotifications(true);
  const { mutate: globalMutate } = useSWRConfig();
  const items = data?.notifications.slice(0, 6) ?? [];

  const markAll = async () => {
    await mutate(
      async (cur) => {
        await api.markRead({ all: true });
        return cur ? { ...cur, unreadCount: 0, notifications: cur.notifications.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) } : cur;
      },
      {
        optimisticData: (cur) =>
          cur ? { ...cur, unreadCount: 0, notifications: cur.notifications.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) } : cur!,
        rollbackOnError: true,
        revalidate: false,
      },
    ).catch(() => toast.error("Couldn't mark as read"));
    void globalMutate((k) => typeof k === "string" && k.startsWith("$inf$"));
  };

  return (
    <section aria-labelledby="inbox-title" className="rounded-[28px] border-2 border-ink bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="inbox-title" className="display text-3xl">
          Inbox
          {data?.unreadCount ? (
            <span className="ml-2 inline-grid h-6 min-w-6 place-items-center rounded-full border-2 border-ink bg-hot px-1.5 align-middle font-mono text-[11px] font-medium">
              {data.unreadCount}
            </span>
          ) : null}
        </h2>
        {data?.unreadCount ? (
          <button type="button" onClick={markAll} className="-mr-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-sm font-semibold hover:bg-paper">
            <CheckCheck className="size-4" aria-hidden /> Mark read
          </button>
        ) : null}
      </div>
      <div className="mt-4">
        {isLoading ? (
          <div className="space-y-2.5">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : error && !data ? (
          <p className="text-sm text-muted">
            Couldn&apos;t load alerts.{" "}
            <button className="font-semibold underline" onClick={() => mutate()}>
              Retry
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="rounded-2xl bg-paper p-4 text-sm text-muted">No alerts yet. When a size you&apos;re watching restocks, it shows up here (and on WhatsApp).</p>
        ) : (
          <ul className="space-y-2.5">
            {items.map((n) => (
              <li key={n.id}>
                <InboxItem n={n} now={now} onOpen={() => void api.markRead({ ids: [n.id] }).then(() => mutate())} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** How long "Undo" is offered; the delete is only sent once this passes. */
const UNDO_MS = 6_000;

export function Dashboard({ demoUrl }: { demoUrl: string }) {
  const { user } = useMe();
  const { data, error, isLoading, mutate } = useWatches(true);
  const now = useNow();
  const push = usePush();
  const [adding, setAdding] = useState(false);
  const [nudgeDismissed, setNudgeDismissed] = useStoredFlag("aagaya:push-nudge-dismissed");
  // Deletes wait for the undo window to pass; until then the card is only hidden.
  const [hidden, setHidden] = useState<ReadonlySet<number>>(() => new Set());
  const pendingDeletes = useRef(new Map<number, { cancelled: boolean }>());

  const watches = (data?.watches ?? []).filter((w) => !hidden.has(w.id));
  const notified = watches.filter((w) => w.status === "notified");
  const active = watches.filter((w) => w.status === "active");
  const paused = watches.filter((w) => w.status === "paused");

  const patchLocal = (id: number, patch: Partial<WatchDTO>) => (cur?: WatchesData): WatchesData => ({
    watches: (cur?.watches ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)),
  });

  const buy = (w: WatchDTO) => window.open(w.product.buyUrl, "_blank", "noopener");

  const update = async (w: WatchDTO, body: UpdateWatchBody, okMsg: string) => {
    try {
      await mutate(
        async (cur) => {
          const { watch } = await api.updateWatch(w.id, body);
          return { watches: (cur?.watches ?? []).map((x) => (x.id === w.id ? watch : x)) };
        },
        {
          optimisticData: patchLocal(w.id, { status: body.status ?? w.status, maxPricePaise: body.maxPricePaise ?? w.maxPricePaise }),
          rollbackOnError: true,
          revalidate: false,
        },
      );
      toast(okMsg);
    } catch (err) {
      if (isApiError(err, "NOT_WATCHABLE")) {
        // Nothing to wait for: the size is buyable right now. Refresh so the card shows that too.
        void mutate();
        toast(`${sizePhraseStart(w.variant.sizeLabel)} is in stock right now — grab it`, {
          description: "No point waiting on a size you can buy. If it sells out again, you can watch it again then.",
          action: { label: "Buy now", onClick: () => buy(w) },
          duration: 9000,
        });
      } else {
        toast.error("Couldn't update that watch. Try again?");
      }
    }
  };

  const commitDelete = useCallback(
    async (w: WatchDTO) => {
      const entry = pendingDeletes.current.get(w.id);
      if (!entry || entry.cancelled) return;
      pendingDeletes.current.delete(w.id);
      try {
        await api.deleteWatch(w.id);
        await mutate((cur) => ({ watches: (cur?.watches ?? []).filter((x) => x.id !== w.id) }), { revalidate: false });
      } catch {
        toast.error("Couldn't remove that watch. Try again?");
      } finally {
        setHidden((h) => {
          const next = new Set(h);
          next.delete(w.id);
          return next;
        });
      }
    },
    [mutate],
  );

  const remove = (w: WatchDTO) => {
    if (pendingDeletes.current.has(w.id)) return;
    const entry = { cancelled: false };
    pendingDeletes.current.set(w.id, entry);
    setHidden((h) => new Set(h).add(w.id));
    const commit = () => void commitDelete(w);
    toast(`Stopped watching ${sizePhrase(w.variant.sizeLabel)}`, {
      description: productDisplayName(w.product.brand, w.product.title),
      duration: UNDO_MS,
      onAutoClose: commit,
      onDismiss: commit,
      action: {
        label: "Undo",
        onClick: () => {
          // Nothing was sent yet, so undo restores the watch exactly as it was (status, price, history).
          entry.cancelled = true;
          pendingDeletes.current.delete(w.id);
          setHidden((h) => {
            const next = new Set(h);
            next.delete(w.id);
            return next;
          });
        },
      },
    });
  };

  // Leaving the page (or closing the tab) inside the undo window still deletes.
  useEffect(() => {
    const pending = pendingDeletes.current;
    const flush = () => {
      for (const [id, entry] of pending) {
        if (entry.cancelled) continue;
        void fetch(`/api/watches/${id}`, { method: "DELETE", keepalive: true, credentials: "same-origin" }).catch(() => {});
      }
      pending.clear();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  const handlers = {
    onPause: (w: WatchDTO) => update(w, { status: "paused" }, `Paused ${sizePhrase(w.variant.sizeLabel)} — no alerts till you resume`),
    onResume: (w: WatchDTO) => update(w, { status: "active" }, `Back on it 👀 Watching ${sizePhrase(w.variant.sizeLabel)}`),
    onRearm: (w: WatchDTO) =>
      update(w, { status: "active" }, `Watching ${sizePhrase(w.variant.sizeLabel)} again — we'll ping on the next restock`),
    onDelete: remove,
  };

  // Push nudge: only where push can actually be turned on, and gone for good once dismissed.
  const pushCanHelp = push.state === "off" || push.state === "needs-install";
  const needsNudge =
    user && user.pushSubscriptions === 0 && !user.telegramLinked && nudgeDismissed === false && pushCanHelp && watches.length > 0;
  const firstName = user?.name?.trim().split(/\s+/)[0];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <SectionLabel>Hey {firstName ?? "sneakerhead"} 👋</SectionLabel>
          <h1 className="display mt-2 text-6xl sm:text-7xl">Your watchlist</h1>
          {watches.length > 0 ? (
            <p className="mt-3 flex flex-wrap gap-2 text-sm">
              {active.length ? (
                <span className="rounded-full border-2 border-ink bg-card px-2.5 py-0.5 font-semibold">{active.length} waiting</span>
              ) : null}
              {notified.length ? (
                <span className="rounded-full border-2 border-ink bg-volt px-2.5 py-0.5 font-semibold">{notified.length} aa gaya</span>
              ) : null}
              {paused.length ? (
                <span className="rounded-full border-2 border-ink/20 px-2.5 py-0.5 font-semibold text-muted">{paused.length} paused</span>
              ) : null}
            </p>
          ) : null}
        </div>
        <div className="flex gap-2.5">
          <Button variant="volt" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
            {adding ? <X className="size-5" aria-hidden /> : <Plus className="size-5" aria-hidden />}
            {adding ? "Close" : "Track a product"}
          </Button>
          <LinkButton href="/dashboard/settings" variant="outline" size="icon" aria-label="Alert settings" title="Alert settings">
            <Settings className="size-5" aria-hidden />
          </LinkButton>
        </div>
      </div>

      {adding ? (
        <div className="mt-6 rounded-[28px] border-2 border-ink bg-card p-4 sm:p-6">
          <p className="mb-3 font-semibold">Paste a Myntra, AJIO or sneaker-store link</p>
          <PasteLinkForm size="md" demoUrl={demoUrl} />
        </div>
      ) : null}

      {needsNudge ? (
        <div className="mt-6 flex flex-col gap-4 rounded-[24px] border-2 border-ink bg-ink p-4 text-paper sm:flex-row sm:items-center sm:p-5" data-surface="dark">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-volt text-ink">
            <BellRing className="size-5" aria-hidden />
          </span>
          <div className="flex-1">
            <p className="font-bold">Restocks sell out in minutes</p>
            <p className="text-sm text-paper/70">Add browser push as a backup to WhatsApp so you never miss the ping.</p>
          </div>
          <div className="flex items-center gap-2">
            <PushNudgeButton variant="volt" push={push} />
            <button
              type="button"
              onClick={() => setNudgeDismissed(true)}
              className="-mr-1.5 grid size-11 shrink-0 place-items-center rounded-xl text-paper/60 hover:bg-paper/10 hover:text-paper"
              aria-label="Dismiss"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_340px] lg:gap-10">
        <div className="min-w-0">
          {isLoading ? (
            <div className="grid gap-4 sm:grid-cols-2" aria-busy>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="rounded-3xl border-2 border-line-soft bg-card p-4">
                  <div className="flex gap-3.5">
                    <Skeleton className="size-24 rounded-2xl" />
                    <div className="flex-1 space-y-2.5 pt-1">
                      <Skeleton className="h-4 w-20" />
                      <Skeleton className="h-5 w-full" />
                      <Skeleton className="h-5 w-1/2" />
                    </div>
                  </div>
                  <Skeleton className="mt-4 h-9 w-32" />
                </div>
              ))}
            </div>
          ) : error && !data ? (
            <div className="rounded-[28px] border-2 border-ink bg-card p-8 text-center">
              <p className="display text-4xl">Watchlist load nahi hui</p>
              <p className="mt-2 text-muted">Something went wrong fetching your watches.</p>
              <Button variant="outline" className="mt-5" onClick={() => mutate()}>
                <RefreshCw className="size-4" aria-hidden /> Try again
              </Button>
            </div>
          ) : watches.length === 0 ? (
            <EmptyWatchlist demoUrl={demoUrl} />
          ) : (
            <>
              <Group id="g-notified" title="Aa gaya! 🎉" hint="Alerts we've sent — here's where each size stands now" items={notified.length}>
                <AnimatePresence mode="popLayout">
                  {notified.map((w) => (
                    <WatchCard key={w.id} w={w} now={now} {...handlers} />
                  ))}
                </AnimatePresence>
              </Group>
              <Group id="g-active" title="Waiting" hint="We check every few minutes" items={active.length}>
                <AnimatePresence mode="popLayout">
                  {active.map((w) => (
                    <WatchCard key={w.id} w={w} now={now} {...handlers} />
                  ))}
                </AnimatePresence>
              </Group>
              <Group id="g-paused" title="Paused" items={paused.length}>
                <AnimatePresence mode="popLayout">
                  {paused.map((w) => (
                    <WatchCard key={w.id} w={w} now={now} {...handlers} />
                  ))}
                </AnimatePresence>
              </Group>
              {active.length === 0 && notified.length === 0 && paused.length > 0 ? (
                <p className="mt-6 text-sm text-muted">Everything&apos;s paused. Resume a watch to start getting alerts again.</p>
              ) : null}
            </>
          )}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <InboxPanel />
          <div className="rounded-[28px] border-2 border-dashed border-ink/30 p-5">
            <p className="flex items-center gap-2 font-bold">
              <Sparkles className="size-4" aria-hidden /> Try a restock
            </p>
            <p className="mt-1 text-sm text-muted">Watch something in the demo store, then flip it back in stock yourself.</p>
            <Link href="/demo-store" className="mt-3 inline-block text-sm font-semibold underline decoration-volt decoration-[3px] underline-offset-4">
              Open demo store →
            </Link>
          </div>
          {watches.length > 0 ? (
            <p className="px-1 text-xs text-muted">
              {plural(watches.length, "watch", "watches")} · one alert per restock per size, then it goes quiet until you tap &ldquo;watch again&rdquo;.
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
