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
import { AdminHeader, AdminOnly, AdminShell, Num, Panel, Section as AdminSection, Stat, StatGrid, Table, td, th } from "./admin-ui";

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
    <Stat
      tone={alert ? "alert" : "default"}
      label={label}
      value={
        <span className="flex items-center justify-between gap-2">
          <span className={cn(value === 0 && "text-ink/35")}>{value.toLocaleString("en-IN")}</span>
          <span className={cn("inline-flex items-center gap-1 text-xs font-semibold tracking-normal", alert ? "text-hot-ink" : "text-mint-ink")}>
            {alert ? <Icon className="size-3.5" aria-hidden /> : <CircleCheck className="size-3.5" aria-hidden />}
            {alert ? "Attention" : "OK"}
          </span>
        </span>
      }
      sub={help}
    />
  );
}

function Section({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <AdminSection title={title} description={description} aside={action} className="mt-10">
      {children}
    </AdminSection>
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

  if (isLoading && !data) return <OpsSkeleton />;

  if (!data) {
    if (isApiError(error, "FORBIDDEN")) return <AdminOnly />;
    return (
      <AdminShell>
        <AdminHeader current="ops" title="Ops" />
        <Panel className="mt-10 px-6 py-12 text-center">
          <p className="text-lg font-semibold">Stats unavailable</p>
          <p className="mt-1 text-sm text-muted">Couldn&apos;t load ops stats. Retrying every 10 seconds.</p>
          <Button variant="outline" className="mt-6" loading={isValidating} onClick={() => void mutate()}>
            <RefreshCw aria-hidden /> Try again
          </Button>
        </Panel>
      </AdminShell>
    );
  }

  const { totals, checks, byStore, byChannel, topProducts, recentFailures, queues } = data;
  // Older API builds may not send it yet.
  const requestedStores = data.requestedStores ?? [];

  return (
    <AdminShell>
      <AdminHeader
        current="ops"
        title="Ops"
        description="Checks, alerts and queues across every store. Refreshes every 10 seconds."
        actions={
          <>
            <span className="mr-1 inline-flex items-center gap-2 text-[13px] text-muted">
              <LiveDot tone={error ? "hot" : "mint"} />
              {error ? "Refresh failed — showing last data" : updatedAt ? `Updated ${timeAgo(new Date(updatedAt).toISOString(), now)}` : "Live"}
            </span>
            <Button variant="outline" size="sm" onClick={() => void mutate()} loading={isValidating}>
              {isValidating ? null : <RefreshCw aria-hidden />} Refresh
            </Button>
          </>
        }
      />

      <StatGrid className="mt-8 grid-cols-2 sm:mt-10 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Users" value={compactNumber(totals.users)} />
        <Stat label="Listings tracked" value={compactNumber(totals.productsTracked)} />
        <Stat label="Active watches" value={compactNumber(totals.activeWatches)} />
        <Stat label="Restocks" value={compactNumber(totals.restocks24h)} sub="last 24h" />
        <Stat label="Alerts sent" value={compactNumber(totals.notificationsSent24h)} sub="last 24h" />
        <Stat label="Buy clicks" value={compactNumber(totals.clicks24h)} sub="last 24h" />
      </StatGrid>

      <Section title="Check health">
        <StatGrid className="grid-cols-2 md:grid-cols-4">
          <HealthTile label="Due now" value={checks.dueNow} icon={Clock} bad={checks.dueNow > 50} help="Listings overdue for a check" />
          <HealthTile label="Failing" value={checks.failing} icon={TriangleAlert} bad help="Consecutive fetch failures" />
          <HealthTile label="Blocked" value={checks.blocked} icon={ShieldAlert} bad help="Store is blocking us" />
          <HealthTile label="Not found" value={checks.notFound} icon={SearchX} bad={false} help="Listing gone from the store" />
        </StatGrid>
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
                  <td className={cn(td, "font-medium")}>{s.name}</td>
                  <td className={cn(td, "text-right")}><Num value={s.products} /></td>
                  <td className={cn(td, "text-right")}><Num value={s.watchers} /></td>
                  <td className={cn(td, "text-right", s.failing > 0 && "font-semibold text-hot-ink")}>
                    {s.failing > 0 ? <OctagonAlert className="mr-1 inline size-3.5 align-[-2px]" aria-label="failing" /> : null}
                    {s.failing > 0 ? s.failing : <Num value={0} />}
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
                    <td className={cn(td, "font-medium")}>{channelLabel(c.channel)}</td>
                    <td className={cn(td, "text-right")}><Num value={c.sent} /></td>
                    <td className={cn(td, "text-right", c.failed > 0 && "font-semibold text-hot-ink")}>{c.failed > 0 ? c.failed : <Num value={0} />}</td>
                    <td className={cn(td, "text-right")}><Num value={c.pending} /></td>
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
                  <Link href={`/p/${p.id}`} className="flex items-center gap-3 font-medium hover:underline hover:underline-offset-4">
                    <ProductImage src={p.imageUrl} alt="" className="size-9 shrink-0 rounded-lg border border-line" imgClassName="object-contain bg-card" />
                    <span className="line-clamp-1">{p.title}</span>
                  </Link>
                </td>
                <td className={cn(td, "text-muted")}>{p.storeName}</td>
                <td className={cn(td, "text-right")}><Num value={p.watcherCount} strong /></td>
                <td className={cn(td, "text-right")}><Num value={p.restockCount} /></td>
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
                  <Link href={`/p/${f.productId}`} className="font-medium hover:underline hover:underline-offset-4">
                    {f.title}
                  </Link>
                  <p className="text-xs text-muted">{f.storeName}</p>
                </td>
                <td className={cn(td, "max-w-[280px]")}>
                  <code className="line-clamp-2 font-mono text-xs break-all text-hot-ink" title={f.lastError ?? undefined}>
                    {f.lastError ?? "—"}
                  </code>
                </td>
                <td className={cn(td, "text-right font-semibold")}>{f.consecutiveFailures}×</td>
                <td className={cn(td, "whitespace-nowrap text-muted")}>{timeAgo(f.lastCheckedAt, now)}</td>
                <td className={cn(td, "text-right")}>
                  <CheckNow productId={f.productId} />
                </td>
              </tr>
            ))
          )}
        </Table>
      </Section>

      <Section title="Requested stores" description="Links people pasted from stores we don't track yet: the demand signal for which store to add next.">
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
                <td className={cn(td, "text-right")}><Num value={r.requests} strong /></td>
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
                <td className={cn(td, "text-right")}><Num value={q.waiting} /></td>
                <td className={cn(td, "text-right")}><Num value={q.active} /></td>
                <td className={cn(td, "text-right")}><Num value={q.delayed} /></td>
                <td className={cn(td, "text-right", q.failed > 0 && "font-semibold text-hot-ink")}>{q.failed > 0 ? q.failed : <Num value={0} />}</td>
              </tr>
            ))
          )}
        </Table>
      </Section>
    </AdminShell>
  );
}

function OpsSkeleton() {
  return (
    <AdminShell>
      <div aria-busy="true" aria-label="Loading ops dashboard">
        <Skeleton className="h-11 w-48 rounded-xl" />
        <Skeleton className="mt-6 h-12 w-32" />
        <Skeleton className="mt-3 h-4 w-80 max-w-full" />
        <div className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-28 bg-card p-5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-3 h-7 w-12" />
            </div>
          ))}
        </div>
        <Skeleton className="mt-12 h-6 w-40" />
        <Skeleton className="mt-4 h-28 rounded-2xl" />
        <Skeleton className="mt-10 h-64 rounded-2xl" />
      </div>
    </AdminShell>
  );
}

export { OpsSkeleton };
