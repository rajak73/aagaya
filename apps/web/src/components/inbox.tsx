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
      <ProductImage src={n.imageUrl} alt="" className="size-14 shrink-0 rounded-xl border-2 border-ink" />
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className={cn("text-[15px] leading-snug", unread ? "font-bold" : "font-semibold text-ink/80")}>{n.title}</span>
          {unread ? <span className="mt-1.5 size-2.5 shrink-0 rounded-full border-2 border-ink bg-volt" aria-label="Unread" /> : null}
        </span>
        <span className="mt-0.5 line-clamp-2 block text-sm text-muted">{n.body}</span>
        <span className="mt-1 block font-mono text-[11px] text-faint">{timeAgo(n.sentAt ?? n.createdAt, now)}</span>
      </span>
    </>
  );
  const cls = cn(
    "flex w-full gap-3 rounded-2xl border-2 p-3 text-left transition",
    unread ? "border-ink bg-volt-soft/60 hover:bg-volt-soft" : "border-line-soft bg-card hover:border-line",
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
      <div className="space-y-3" aria-busy>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3 rounded-2xl border-2 border-line-soft p-3">
            <Skeleton className="size-14 rounded-xl" />
            <div className="flex-1 space-y-2 py-1">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-line p-6 text-center">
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
      <div className="rounded-3xl border-2 border-dashed border-line bg-paper px-6 py-10 text-center">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl border-2 border-ink bg-card shadow-hard-sm">
          <InboxIcon className="size-6" aria-hidden />
        </div>
        <p className="mt-4 font-bold">All quiet for now</p>
        <p className="mx-auto mt-1 max-w-64 text-sm text-muted">
          When a size you&apos;re watching restocks, the alert lands here too.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-muted">{unread > 0 ? `${unread} unread` : "You're all caught up"}</p>
        {unread > 0 ? (
          <button
            type="button"
            onClick={markAll}
            className="-mr-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold underline-offset-4 hover:underline"
          >
            <CheckCheck className="size-4" aria-hidden /> Mark all read
          </button>
        ) : null}
      </div>
      <ul className="space-y-2.5">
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
          "relative grid size-11 place-items-center rounded-xl border-2 border-transparent transition",
          tone === "dark" ? "text-paper hover:border-paper/40 hover:bg-paper/10" : "hover:border-ink hover:bg-card",
          className,
        )}
        aria-label={unread > 0 ? `Inbox, ${unread} unread` : "Inbox"}
      >
        <Bell className={cn("size-[22px]", unread > 0 && "animate-wiggle")} aria-hidden />
        <AnimatePresence>
          {unread > 0 ? (
            <motion.span
              key={unread}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.4, opacity: 0 }}
              transition={{ type: "spring", stiffness: 500, damping: 20 }}
              className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-ink bg-hot px-1 font-mono text-[10px] leading-none font-medium text-ink"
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
