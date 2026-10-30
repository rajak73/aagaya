"use client";

import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { CircleCheck, Clock, OctagonAlert, RefreshCw, SearchX, ShieldAlert, TriangleAlert } from "lucide-react";
import { api, isApiError, keys } from "@/lib/api";
import type { AdminStatsDTO } from "@/lib/contracts";
import { useNow } from "@/lib/hooks";
import { channelLabel, cn, compactNumber, timeAgo } from "@/lib/utils";
import { ProductImage } from "@/components/product-bits";
import { LiveDot, Skeleton } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";

function Tile({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="rounded-2xl border-2 border-ink/10 bg-card p-4">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="mt-2 font-display text-4xl leading-none tabular-nums">{compactNumber(value)}</p>
      {sub ? <p className="mt-1 text-[11px] text-faint">{sub}</p> : null}
    </div>
  );
}

function HealthTile({
  label,
  value,
  icon: Icon,
  bad,
  help,
}: {
  label: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  bad: boolean;
  help: string;
}) {
  const alert = bad && value > 0;
  return (
    <div className={cn("rounded-2xl border-2 p-4", alert ? "border-hot-ink bg-hot-soft" : "border-ink/10 bg-card")}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-muted">{label}</p>
        <span className={cn("inline-flex items-center gap-1 text-[11px] font-semibold", alert ? "text-hot-ink" : "text-mint-ink")}>
          {alert ? <Icon className="size-3.5" aria-hidden /> : <CircleCheck className="size-3.5" aria-hidden />}
          {alert ? "Attention" : "OK"}
        </span>
      </div>
      <p className="mt-2 font-display text-4xl leading-none tabular-nums">{value.toLocaleString("en-IN")}</p>
      <p className="mt-1 text-[11px] text-faint">{help}</p>
    </div>
  );
}

function Table({ head, children, caption }: { head: React.ReactNode; children: React.ReactNode; caption: string }) {
  return (
    <div className="relative overflow-x-auto rounded-2xl border-2 border-ink/10 bg-card">
      <table className="w-full min-w-[420px] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b-2 border-ink/10 text-xs text-muted">{head}</thead>
        <tbody className="divide-y divide-ink/[0.07] tabular-nums">{children}</tbody>
      </table>
    </div>
  );
}

const th = "px-3.5 py-2.5 font-semibold";
const td = "px-3.5 py-2.5";

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="mt-8 min-w-0">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function CheckNow({ productId }: { productId: number }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api.adminCheck(productId);
          toast("Check queued", { description: `Product #${productId} goes to the front of the queue.` });
        } catch {
          toast.error("Couldn't queue a check");
        } finally {
          setBusy(false);
        }
      }}
    >
      <RefreshCw className="size-3.5" aria-hidden /> Check now
    </Button>
  );
}

export function AdminDashboard() {
  const now = useNow(5000);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const { data, error, isLoading, isValidating, mutate } = useSWR<AdminStatsDTO>(keys.adminStats, {
    refreshInterval: 10_000,
    onSuccess: () => setUpdatedAt(Date.now()),
  });

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6" aria-busy>
        <Skeleton className="h-12 w-40" />
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="mt-8 h-64 rounded-2xl" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-16 text-center">
        <p className="display text-5xl">{isApiError(error, "FORBIDDEN") ? "Admins only" : "Stats unavailable"}</p>
        <p className="mt-2 text-muted">{isApiError(error, "FORBIDDEN") ? "Your account doesn't have admin access." : "Couldn't load ops stats. Retrying every 10s."}</p>
      </div>
    );
  }

  const { totals, checks, byStore, byChannel, topProducts, recentFailures, queues } = data;
  // Older API builds may not send it yet.
  const requestedStores = data.requestedStores ?? [];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.18em] text-muted uppercase">Admin</p>
          <h1 className="display mt-1 text-5xl">Ops</h1>
        </div>
        <div className="flex items-center gap-3 text-sm text-muted">
          <span className="inline-flex items-center gap-2">
            <LiveDot tone={error ? "hot" : "mint"} className="scale-75" />
            {error ? "Refresh failed — showing last data" : updatedAt ? `Updated ${timeAgo(new Date(updatedAt).toISOString(), now)}` : "Live"}
          </span>
          <Button variant="outline" size="sm" onClick={() => void mutate()} loading={isValidating}>
            <RefreshCw className="size-3.5" aria-hidden /> Refresh
          </Button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Users" value={totals.users} />
        <Tile label="Listings tracked" value={totals.productsTracked} />
        <Tile label="Active watches" value={totals.activeWatches} />
        <Tile label="Restocks" value={totals.restocks24h} sub="last 24h" />
        <Tile label="Alerts sent" value={totals.notificationsSent24h} sub="last 24h" />
        <Tile label="Buy clicks" value={totals.clicks24h} sub="last 24h" />
      </div>

      <Section title="Check health">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <HealthTile label="Due now" value={checks.dueNow} icon={Clock} bad={checks.dueNow > 50} help="Listings overdue for a check" />
          <HealthTile label="Failing" value={checks.failing} icon={TriangleAlert} bad help="Consecutive fetch failures" />
          <HealthTile label="Blocked" value={checks.blocked} icon={ShieldAlert} bad help="Store is blocking us" />
          <HealthTile label="Not found" value={checks.notFound} icon={SearchX} bad={false} help="Listing gone from the store" />
        </div>
      </Section>

      <div className="grid grid-cols-1 gap-x-6 lg:grid-cols-2">
        <Section title="By store">
          <Table
            caption="Products, watchers and failures per store"
            head={
              <tr>
                <th className={th}>Store</th>
                <th className={cn(th, "text-right")}>Products</th>
                <th className={cn(th, "text-right")}>Watchers</th>
                <th className={cn(th, "text-right")}>Failing</th>
              </tr>
            }
          >
            {byStore.length === 0 ? (
              <tr>
                <td className={cn(td, "text-muted")} colSpan={4}>No stores yet</td>
              </tr>
            ) : (
              byStore.map((s) => (
                <tr key={s.slug}>
                  <td className={cn(td, "font-semibold")}>{s.name}</td>
                  <td className={cn(td, "text-right")}>{s.products.toLocaleString("en-IN")}</td>
                  <td className={cn(td, "text-right")}>{s.watchers.toLocaleString("en-IN")}</td>
                  <td className={cn(td, "text-right", s.failing > 0 && "font-bold text-hot-ink")}>
                    {s.failing > 0 ? <OctagonAlert className="mr-1 inline size-3.5 align-[-2px]" aria-label="failing" /> : null}
                    {s.failing}
                  </td>
                </tr>
              ))
            )}
          </Table>
        </Section>

        <Section title="By channel · 24h">
          <Table
            caption="Notifications by channel and status"
            head={
              <tr>
                <th className={th}>Channel</th>
                <th className={cn(th, "text-right")}>Sent</th>
                <th className={cn(th, "text-right")}>Failed</th>
                <th className={cn(th, "text-right")}>Pending</th>
                <th className={cn(th, "w-28")}>Delivery</th>
              </tr>
            }
          >
            {byChannel.length === 0 ? (
              <tr>
                <td className={cn(td, "text-muted")} colSpan={5}>Nothing sent yet</td>
              </tr>
            ) : (
              byChannel.map((c) => {
                const total = c.sent + c.failed;
                const rate = total ? Math.round((c.sent / total) * 100) : null;
                return (
                  <tr key={c.channel}>
                    <td className={cn(td, "font-semibold")}>{channelLabel(c.channel)}</td>
                    <td className={cn(td, "text-right")}>{c.sent.toLocaleString("en-IN")}</td>
                    <td className={cn(td, "text-right", c.failed > 0 && "font-bold text-hot-ink")}>{c.failed}</td>
                    <td className={cn(td, "text-right")}>{c.pending}</td>
                    <td className={td}>
                      {rate === null ? (
                        <span className="text-xs text-faint">—</span>
                      ) : (
                        <span className="flex items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper-2" aria-hidden>
                            <span className={cn("block h-full rounded-full", rate >= 95 ? "bg-mint" : rate >= 80 ? "bg-[#e8a317]" : "bg-hot")} style={{ width: `${rate}%` }} />
                          </span>
                          <span className="w-9 text-right text-xs">{rate}%</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </Table>
        </Section>
      </div>

      <Section title="Top watched products">
        <Table
          caption="Most watched products"
          head={
            <tr>
              <th className={th}>Product</th>
              <th className={th}>Store</th>
              <th className={cn(th, "text-right")}>Watchers</th>
              <th className={cn(th, "text-right")}>Restocks</th>
            </tr>
          }
        >
          {topProducts.length === 0 ? (
            <tr>
              <td className={cn(td, "text-muted")} colSpan={4}>No watches yet</td>
            </tr>
          ) : (
            topProducts.map((p) => (
              <tr key={p.id}>
                <td className={td}>
                  <Link href={`/p/${p.id}`} className="flex items-center gap-2.5 font-semibold hover:underline">
                    <ProductImage src={p.imageUrl} alt="" className="size-9 shrink-0 rounded-lg border border-ink/10" />
                    <span className="line-clamp-1">{p.title}</span>
                  </Link>
                </td>
                <td className={cn(td, "text-muted")}>{p.storeName}</td>
                <td className={cn(td, "text-right font-semibold")}>{p.watcherCount}</td>
                <td className={cn(td, "text-right")}>{p.restockCount}</td>
              </tr>
            ))
          )}
        </Table>
      </Section>

      <Section title="Recent failures">
        <Table
          caption="Listings whose last checks failed"
          head={
            <tr>
              <th className={th}>Product</th>
              <th className={th}>Last error</th>
              <th className={cn(th, "text-right")}>Streak</th>
              <th className={th}>Last checked</th>
              <th className={th}>
                <span className="sr-only">Action</span>
              </th>
            </tr>
          }
        >
          {recentFailures.length === 0 ? (
            <tr>
              <td className={cn(td, "text-mint-ink")} colSpan={5}>
                <CircleCheck className="mr-1.5 inline size-4 align-[-3px]" aria-hidden /> No failing listings. Sab badhiya.
              </td>
            </tr>
          ) : (
            recentFailures.map((f) => (
              <tr key={f.productId} className="align-top">
                <td className={td}>
                  <Link href={`/p/${f.productId}`} className="font-semibold hover:underline">
                    {f.title}
                  </Link>
                  <p className="text-xs text-muted">{f.storeName}</p>
                </td>
                <td className={cn(td, "max-w-[280px]")}>
                  <code className="line-clamp-2 font-mono text-xs break-all text-hot-ink" title={f.lastError ?? undefined}>
                    {f.lastError ?? "—"}
                  </code>
                </td>
                <td className={cn(td, "text-right font-bold")}>{f.consecutiveFailures}×</td>
                <td className={cn(td, "whitespace-nowrap text-muted")}>{timeAgo(f.lastCheckedAt, now)}</td>
                <td className={cn(td, "text-right")}>
                  <CheckNow productId={f.productId} />
                </td>
              </tr>
            ))
          )}
        </Table>
      </Section>

      <Section title="Requested stores">
        <p className="-mt-1 mb-3 text-sm text-muted">
          Links people pasted from stores we don&apos;t track yet — the demand signal for which store to add next.
        </p>
        <Table
          caption="Unsupported stores people tried, most requested first"
          head={
            <tr>
              <th className={th}>Domain</th>
              <th className={cn(th, "text-right")}>Requests</th>
              <th className={th}>Last requested</th>
            </tr>
          }
        >
          {requestedStores.length === 0 ? (
            <tr>
              <td className={cn(td, "text-muted")} colSpan={3}>
                <SearchX className="mr-1.5 inline size-4 align-[-3px]" aria-hidden /> No requests yet.
              </td>
            </tr>
          ) : (
            requestedStores.map((r) => (
              <tr key={r.domain}>
                <td className={cn(td, "font-mono text-xs font-medium break-all")}>{r.domain}</td>
                <td className={cn(td, "text-right font-bold")}>{r.requests.toLocaleString("en-IN")}</td>
                <td className={cn(td, "whitespace-nowrap text-muted")}>{timeAgo(r.lastRequestedAt, now)}</td>
              </tr>
            ))
          )}
        </Table>
      </Section>

      <Section title="Queues">
        <Table
          caption="BullMQ queue depths"
          head={
            <tr>
              <th className={th}>Queue</th>
              <th className={cn(th, "text-right")}>Waiting</th>
              <th className={cn(th, "text-right")}>Active</th>
              <th className={cn(th, "text-right")}>Delayed</th>
              <th className={cn(th, "text-right")}>Failed</th>
            </tr>
          }
        >
          {queues.length === 0 ? (
            <tr>
              <td className={cn(td, "text-muted")} colSpan={5}>No queues reported</td>
            </tr>
          ) : (
            queues.map((q) => (
              <tr key={q.name}>
                <td className={cn(td, "font-mono text-xs font-medium")}>{q.name}</td>
                <td className={cn(td, "text-right")}>{q.waiting}</td>
                <td className={cn(td, "text-right")}>{q.active}</td>
                <td className={cn(td, "text-right")}>{q.delayed}</td>
                <td className={cn(td, "text-right", q.failed > 0 && "font-bold text-hot-ink")}>{q.failed}</td>
              </tr>
            ))
          )}
        </Table>
      </Section>
    </div>
  );
}
