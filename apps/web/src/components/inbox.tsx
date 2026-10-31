"use client";

import { AnimatePresence, motion } from "motion/react";
import { Bell, BellRing, CheckCheck, Inbox as InboxIcon } from "lucide-react";
import { useEffect, useState } from "react";
import useSWRInfinite from "swr/infinite";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { api, keys } from "@/lib/api";
import type { NotificationDTO, NotificationsPageDTO } from "@/lib/contracts";
import { useNotifications, useNow } from "@/lib/hooks";
import { cn, timeAgo } from "@/lib/utils";
import { ProductImage } from "./product-bits";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/bits";
import { Sheet } from "./ui/sheet";

export function InboxItem({
  n,
  now,
  onOpen,
  className,
}: {
  n: NotificationDTO;
  now: number;
  onOpen?: (n: NotificationDTO) => void;
  className?: string;
}) {
  const unread = !n.readAt;
  const content = (
    <>
      <ProductImage src={n.imageUrl} alt="" className="size-12 shrink-0 rounded-lg border border-line" />
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className={cn("text-[15px] leading-snug", unread ? "font-semibold text-ink" : "font-medium text-ink/75")}>{n.title}</span>
          {unread ? <span className="mt-1.5 size-2 shrink-0 rounded-full bg-hot" aria-label="Unread" /> : null}
        </span>
        <span className="mt-0.5 line-clamp-2 block text-[13px] leading-[18px] text-muted">{n.body}</span>
        <span className="mt-1 block text-xs text-faint">{timeAgo(n.sentAt ?? n.createdAt, now)}</span>
      </span>
    </>
  );
  const cls = cn(
    "flex w-full gap-3 rounded-xl p-2.5 text-left transition-colors",
    unread ? "bg-volt-soft/45 hover:bg-volt-soft/70" : "hover:bg-paper-2/70",
    className,
  );
  if (n.url) {
    return (
      <a href={n.url} target="_blank" rel="noopener" className={cls} onClick={() => onOpen?.(n)}>
        {content}
      </a>
    );
  }
  return <div className={cls}>{content}</div>;
}

const pageKey = (index: number, prev: NotificationsPageDTO | null) => {
  if (index === 0) return keys.notifications;
  if (!prev?.nextCursor) return null;
  return `${keys.notifications}?cursor=${prev.nextCursor}`;
};

function InboxList({ open }: { open: boolean }) {
  const now = useNow();
  const { mutate: globalMutate } = useSWRConfig();
  const { data, error, size, setSize, isLoading, isValidating, mutate } = useSWRInfinite<NotificationsPageDTO>(
    open ? pageKey : () => null,
    { revalidateFirstPage: true },
  );
  const items = data?.flatMap((p) => p.notifications) ?? [];
  const unread = data?.[0]?.unreadCount ?? 0;
  const hasMore = Boolean(data?.[data.length - 1]?.nextCursor);

  const markLocal = (ids: number[] | "all") => {
    const stamp = new Date().toISOString();
    mutate(
      (pages) =>
        pages?.map((p) => ({
          ...p,
          unreadCount: ids === "all" ? 0 : Math.max(0, p.unreadCount - ids.length),
          notifications: p.notifications.map((x) =>
            ids === "all" || ids.includes(x.id) ? { ...x, readAt: x.readAt ?? stamp } : x,
          ),
        })),
      { revalidate: false },
    );
  };

  const markAll = async () => {
    markLocal("all");
    try {
      await api.markRead({ all: true });
    } catch {
      toast.error("Couldn't mark as read. Try again?");
    }
    globalMutate(keys.notifications);
    mutate();
  };

  const onOpen = async (n: NotificationDTO) => {
    if (n.readAt) return;
    markLocal([n.id]);
    try {
      await api.markRead({ ids: [n.id] });
    } finally {
      globalMutate(keys.notifications);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-2" aria-busy>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3 p-2.5">
            <Skeleton className="size-12 rounded-lg" />
            <div className="flex-1 space-y-2 py-1">
              <Skeleton className="h-4 w-3/4 rounded-md" />
              <Skeleton className="h-3 w-full rounded-md" />
              <Skeleton className="h-3 w-1/3 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl bg-paper-2/60 p-6 text-center">
        <p className="font-semibold">Inbox load nahi hua.</p>
        <p className="mt-1 text-sm text-muted">Check your connection and try again.</p>
        <Button size="sm" variant="outline" className="mt-4" onClick={() => mutate()}>
          Retry
        </Button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="rounded-2xl bg-paper-2/60 px-6 py-10 text-center">
        <div className="mx-auto grid size-12 place-items-center rounded-xl bg-card text-muted shadow-e1">
          <InboxIcon className="size-5" aria-hidden />
        </div>
        <p className="mt-4 font-semibold">All quiet for now</p>
        <p className="mx-auto mt-1 max-w-64 text-sm text-muted">
          When a size you&apos;re watching restocks, the alert lands here too.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[13px] text-muted">{unread > 0 ? `${unread} unread` : "You're all caught up"}</p>
        {unread > 0 ? (
          <button
            type="button"
            onClick={markAll}
            className="-mr-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold text-muted hover:bg-paper-2 hover:text-ink"
          >
            <CheckCheck className="size-4" aria-hidden /> Mark all read
          </button>
        ) : null}
      </div>
      <ul className="-mx-2.5 space-y-1">
        {items.map((n) => (
          <li key={n.id}>
            <InboxItem n={n} now={now} onOpen={onOpen} />
          </li>
        ))}
      </ul>
      {hasMore ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-4 w-full"
          loading={isValidating && size > (data?.length ?? 0)}
          onClick={() => setSize(size + 1)}
        >
          Load older
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Newest in-app alert id this browser tab has already seen (or toasted). Module-level so it
 * survives the bell remounting between the site and the demo store; undefined until the first
 * inbox load, which only sets the baseline (an empty inbox is a baseline of 0, so the very first
 * alert still toasts).
 */
let seenUpTo: number | undefined;

/** Header bell: unread badge, inbox sheet, and a toast when a fresh alert lands while you browse. */
export function NotificationBell({ className, tone = "light" }: { className?: string; tone?: "light" | "dark" }) {
  const [open, setOpen] = useState(false);
  const { data } = useNotifications(true);
  const unread = data?.unreadCount ?? 0;

  useEffect(() => {
    if (!data) return;
    const newestId = data.notifications[0]?.id ?? 0;
    if (seenUpTo === undefined) {
      seenUpTo = newestId;
      return;
    }
    const fresh = data.notifications.filter((n) => n.id > seenUpTo! && !n.readAt);
    seenUpTo = Math.max(seenUpTo, newestId);
    const latest = fresh[0];
    if (!latest) return;
    toast(latest.title, {
      id: `alert-${latest.id}`,
      description: fresh.length > 1 ? `${latest.body} (+${fresh.length - 1} more in your inbox)` : latest.body,
      icon: <BellRing className="size-4" aria-hidden />,
      action: latest.url ? { label: "Buy now", onClick: () => window.open(latest.url!, "_blank", "noopener") } : undefined,
      duration: 10_000,
    });
  }, [data]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "relative grid size-11 place-items-center rounded-xl transition-colors",
          tone === "dark" ? "text-paper hover:bg-paper/10" : "text-ink hover:bg-ink/[0.06]",
          className,
        )}
        aria-label={unread > 0 ? `Inbox, ${unread} unread` : "Inbox"}
      >
        {/* Keyed by the count: the bell nudges once when a new alert arrives, then rests. */}
        <Bell key={unread} className={cn("size-[22px] origin-top", unread > 0 && "animate-wiggle")} aria-hidden />
        <AnimatePresence>
          {unread > 0 ? (
            <motion.span
              key={unread}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.4, opacity: 0 }}
              transition={{ type: "spring", stiffness: 500, damping: 24 }}
              className={cn(
                "absolute top-1 right-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-hot px-1 text-[11px] leading-none font-semibold text-ink tabular-nums ring-2",
                tone === "dark" ? "ring-ink" : "ring-paper",
              )}
              aria-hidden
            >
              {unread > 99 ? "99+" : unread}
            </motion.span>
          ) : null}
        </AnimatePresence>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Inbox" description="Every alert we've sent you, newest first." side="right">
        <InboxList open={open} />
      </Sheet>
    </>
  );
}
