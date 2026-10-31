"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { ArrowRight, BellRing, CheckCheck, Plus, RefreshCw, Settings, Sparkles, X } from "lucide-react";
import { api, isApiError } from "@/lib/api";
import type { UpdateWatchBody, WatchDTO } from "@/lib/contracts";
import { productDisplayName } from "@aagaya/shared";
import { useMe, useNotifications, useNow, useStoredFlag, useWatches } from "@/lib/hooks";
import { sizePhrase, sizePhraseStart } from "@/lib/product";
import { plural } from "@/lib/utils";
import { PushNudgeButton, usePush } from "@/components/channels/channel-controls";
import { InboxItem } from "@/components/inbox";
import { PasteLinkForm } from "@/components/paste-link-form";
import { Badge, SectionLabel, Skeleton } from "@/components/ui/bits";
import { Button, LinkButton } from "@/components/ui/button";
import { WatchCard } from "./watch-card";

type WatchesData = { watches: WatchDTO[] };

function EmptyWatchlist({ demoUrl }: { demoUrl: string }) {
  return (
    <div className="surface rounded-2xl px-5 py-10 text-center sm:px-10 sm:py-14">
      <svg viewBox="0 0 160 120" className="mx-auto h-24 w-auto" aria-hidden>
        <ellipse cx="80" cy="108" rx="58" ry="5" fill="#121210" opacity=".07" />
        <path d="M24 48h112v52a6 6 0 0 1-6 6H30a6 6 0 0 1-6-6z" fill="#ebe6d7" stroke="#121210" strokeWidth="3" strokeLinejoin="round" />
        <path d="M24 48l14-22h84l14 22z" fill="#fffdf7" stroke="#121210" strokeWidth="3" strokeLinejoin="round" />
        <rect x="56" y="62" width="48" height="16" rx="4" fill="#c6ff3d" stroke="#121210" strokeWidth="3" />
        <path d="M120 12l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#121210" />
        <circle cx="34" cy="16" r="4.5" fill="#ff5a36" />
      </svg>
      <h2 className="mt-6 text-xl font-semibold tracking-[-0.015em]">Shoebox khaali hai</h2>
      <p className="mx-auto mt-1.5 max-w-md text-[15px] text-muted">
        You&apos;re not watching anything yet. Something sold out in your size? Paste the link and we&apos;ll keep an eye on it.
      </p>
      <PasteLinkForm className="mx-auto mt-7 max-w-lg text-left" size="md" demoUrl={demoUrl} />
      <p className="mt-6 text-sm text-muted">
        Or{" "}
        <Link href="/demo-store" className="font-semibold text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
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
        <h2 id={id} className="text-lg font-semibold tracking-[-0.015em]">
          {title} <span className="ml-1 font-normal text-faint tabular-nums">{items}</span>
        </h2>
        {hint ? <p className="hidden text-[13px] text-muted sm:block">{hint}</p> : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

/** Fills the empty half of the grid next to a lone watch card (desktop): the one "add something" tile. */
function AddAnotherTile({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group hidden min-h-[180px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong p-6 text-center transition-colors hover:border-ink/40 hover:bg-card/60 sm:flex"
    >
      <span className="grid size-10 place-items-center rounded-full bg-paper-2 text-ink transition-colors group-hover:bg-ink group-hover:text-paper">
        <Plus className="size-5" aria-hidden />
      </span>
      <span className="text-[15px] font-semibold">Track another product</span>
      <span className="max-w-[16em] text-[13px] leading-[18px] text-muted">Paste a link, or watch a second size in the demo store.</span>
    </button>
  );
}

function InboxPanel({ guest }: { guest: boolean }) {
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
    <section aria-labelledby="inbox-title" className="surface rounded-2xl p-5">
      <div className="flex min-h-9 items-center justify-between gap-2">
        <h2 id="inbox-title" className="flex items-center gap-2 text-lg font-semibold tracking-[-0.015em]">
          Inbox
          {data?.unreadCount ? (
            <Badge tone="ink" className="h-5 min-w-5 justify-center rounded-full px-1.5 tabular-nums">
              {data.unreadCount}
            </Badge>
          ) : null}
        </h2>
        {data?.unreadCount ? (
          <button
            type="button"
            onClick={markAll}
            className="-mr-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-muted hover:bg-paper-2 hover:text-ink"
          >
            <CheckCheck className="size-4" aria-hidden /> Mark all read
          </button>
        ) : null}
      </div>
      <div className="mt-3">
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-[72px] rounded-xl" />
            <Skeleton className="h-[72px] rounded-xl" />
          </div>
        ) : error && !data ? (
          <p className="text-sm text-muted">
            Couldn&apos;t load alerts.{" "}
            <button className="font-semibold text-ink underline underline-offset-4" onClick={() => mutate()}>
              Retry
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="flex gap-2.5 text-sm text-muted">
            <BellRing className="mt-0.5 size-4 shrink-0" aria-hidden />
            No alerts yet. When a size you&apos;re watching restocks, it shows up here{guest ? " (and as browser push, if it's on)" : " (and on WhatsApp)"}.
          </p>
        ) : (
          <ul className="-mx-2.5 space-y-1">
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
  const { data: inbox } = useNotifications(true);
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
  const isEmpty = Boolean(data) && watches.length === 0;
  const guest = user?.isGuest === true;
  // "Try a restock" is for people who haven't felt an alert land yet.
  const hadRestock = notified.length > 0 || (inbox?.notifications.length ?? 0) > 0;
  const openAdd = () => {
    setAdding(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-6 sm:py-12 lg:px-8">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <SectionLabel>Hey {firstName ?? "sneakerhead"}</SectionLabel>
          <h1 className="display mt-2 text-[36px] sm:text-5xl">Your watchlist</h1>
          {watches.length > 0 ? (
            <p className="mt-3 flex flex-wrap gap-1.5">
              {notified.length ? <Badge tone="volt">{notified.length} aa gaya!</Badge> : null}
              {active.length ? <Badge tone="neutral">{active.length} waiting</Badge> : null}
              {paused.length ? <Badge tone="outline">{paused.length} paused</Badge> : null}
            </p>
          ) : null}
        </div>
        <div className="flex gap-2">
          {/* Ink, not volt: volt belongs to "Buy now" on a restocked card. An empty list shows the paste box instead. */}
          {isEmpty ? null : (
            <Button variant="primary" onClick={() => setAdding((a) => !a)} aria-expanded={adding} className="flex-1 sm:flex-none">
              {adding ? <X aria-hidden /> : <Plus aria-hidden />}
              {adding ? "Close" : "Track a product"}
            </Button>
          )}
          <LinkButton href="/dashboard/settings" variant="outline" size="icon" aria-label="Alert settings" title="Alert settings">
            <Settings aria-hidden />
          </LinkButton>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {adding && !isEmpty ? (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            className="surface mt-6 rounded-2xl p-5 sm:p-6"
          >
            <p className="mb-3 text-[15px] font-semibold">Paste a Myntra, AJIO or sneaker-store link</p>
            <PasteLinkForm size="md" demoUrl={demoUrl} />
          </motion.div>
        ) : null}
      </AnimatePresence>

      {needsNudge ? (
        <div className="surface mt-6 flex flex-col gap-4 rounded-2xl p-4 sm:flex-row sm:items-center sm:p-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink text-volt">
            <BellRing className="size-5" aria-hidden />
          </span>
          <div className="flex-1">
            <p className="font-semibold">Restocks sell out in minutes</p>
            <p className="text-sm text-muted">
              {guest ? "Turn on browser push so the alert reaches you even with this tab closed." : "Add browser push as a backup to WhatsApp so you never miss the ping."}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <PushNudgeButton variant="primary" push={push} />
            <button
              type="button"
              onClick={() => setNudgeDismissed(true)}
              className="-mr-1.5 grid size-11 shrink-0 place-items-center rounded-xl text-faint hover:bg-paper-2 hover:text-ink"
              aria-label="Dismiss"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0">
          {isLoading ? (
            <div className="grid gap-4 sm:grid-cols-2" aria-busy>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="surface rounded-2xl p-4">
                  <div className="flex gap-4">
                    <Skeleton className="size-24 rounded-xl" />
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
            <div className="surface rounded-2xl p-8 text-center">
              <p className="text-xl font-semibold tracking-[-0.015em]">Watchlist load nahi hui</p>
              <p className="mt-1.5 text-muted">Something went wrong fetching your watches.</p>
              <Button variant="outline" className="mt-5" onClick={() => mutate()}>
                <RefreshCw aria-hidden /> Try again
              </Button>
            </div>
          ) : watches.length === 0 ? (
            <EmptyWatchlist demoUrl={demoUrl} />
          ) : (
            <>
              <Group id="g-notified" title="Aa gaya!" hint="Alerts we've sent — here's where each size stands now" items={notified.length}>
                <AnimatePresence mode="popLayout">
                  {notified.map((w) => (
                    <WatchCard key={w.id} w={w} now={now} {...handlers} />
                  ))}
                </AnimatePresence>
                {watches.length === 1 && notified.length === 1 ? <AddAnotherTile onClick={openAdd} /> : null}
              </Group>
              <Group id="g-active" title="Waiting" hint="We check every few minutes" items={active.length}>
                <AnimatePresence mode="popLayout">
                  {active.map((w) => (
                    <WatchCard key={w.id} w={w} now={now} {...handlers} />
                  ))}
                </AnimatePresence>
                {watches.length === 1 && active.length === 1 ? <AddAnotherTile onClick={openAdd} /> : null}
              </Group>
              <Group id="g-paused" title="Paused" items={paused.length}>
                <AnimatePresence mode="popLayout">
                  {paused.map((w) => (
                    <WatchCard key={w.id} w={w} now={now} {...handlers} />
                  ))}
                </AnimatePresence>
                {watches.length === 1 && paused.length === 1 ? <AddAnotherTile onClick={openAdd} /> : null}
              </Group>
              {active.length === 0 && notified.length === 0 && paused.length > 0 ? (
                <p className="mt-6 text-sm text-muted">Everything&apos;s paused. Resume a watch to start getting alerts again.</p>
              ) : null}
            </>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <InboxPanel guest={guest} />
          {hadRestock ? null : (
          <div className="rounded-2xl border border-line p-5">
            <p className="flex items-center gap-2 text-[15px] font-semibold">
              <Sparkles className="size-4" aria-hidden /> Try a restock
            </p>
            <p className="mt-1 text-sm text-muted">Watch something in the demo store, then flip it back in stock yourself.</p>
            <Link
              href="/demo-store"
              className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline decoration-ink/30 underline-offset-4 hover:decoration-ink"
            >
              Open demo store <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          )}
          {watches.length > 0 ? (
            <p className="px-1 text-xs leading-5 text-faint">
              {plural(watches.length, "watch", "watches")} · one alert per restock per size, then it goes quiet until you tap &ldquo;watch again&rdquo;.
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
