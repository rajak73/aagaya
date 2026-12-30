"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Check, CircleCheck, CircleDashed, Copy, Download, RefreshCw, Users } from "lucide-react";
import { WAITLIST_STORE_OPTIONS } from "@aagaya/shared";
import { api, isApiError, keys } from "@/lib/api";
import type { AdminWaitlistDTO } from "@/lib/contracts";
import { hostOf } from "@/lib/copy";
import { useNow } from "@/lib/hooks";
import { cn, formatDateTime, plural, timeAgo } from "@/lib/utils";
import { Badge, LiveDot, Skeleton } from "@/components/ui/bits";
import { Button, buttonClasses } from "@/components/ui/button";
import { AdminHeader, AdminOnly, AdminShell, ChartPanel, Num, Panel, Section, Stat, StatGrid, Table, td, th } from "./admin-ui";
import { DailyColumns, Meter, ShareBars, shortDay, type ShareRow } from "./charts";

type Data = AdminWaitlistDTO;
type Recent = Data["recent"][number];

const SOURCE_LABEL: Record<string, string> = {
  referral: "Friend's link",
  direct: "Direct",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  youtube: "YouTube",
  linkedin: "LinkedIn",
};
const sourceLabel = (s: string) => SOURCE_LABEL[s] ?? s.charAt(0).toUpperCase() + s.slice(1);

const STORE_LABEL = new Map<string, string>(WAITLIST_STORE_OPTIONS.map((o) => [o.id, o.label]));
const FREQ_LABEL: Record<string, string> = { rarely: "Rarely", sometimes: "Sometimes", often: "Often", always: "Always" };
const PAY_LABEL: Record<string, string> = { yes: "Yes", maybe: "Maybe", no: "No" };

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const sum = (rows: { count: number }[]) => rows.reduce((s, r) => s + r.count, 0);

/** Hides the site chrome when the founder prints the dashboard (charts are SVG, so they print). */
const PRINT_CSS = "@media print{body>header,body>footer{display:none!important}main{padding:0!important}}";

/* ------------------------------------------------------------------ wrapper (data + states) */

export function WaitlistDashboard() {
  const now = useNow(15_000);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const { data, error, isLoading, isValidating, mutate } = useSWR<Data>(keys.adminWaitlist, {
    refreshInterval: 30_000,
    onSuccess: () => setUpdatedAt(Date.now()),
  });

  if (isLoading && !data) return <WaitlistSkeleton />;
  if (!data) {
    if (isApiError(error, "FORBIDDEN")) return <AdminOnly />;
    return (
      <AdminShell>
        <AdminHeader current="waitlist" title="Waitlist" />
        <Panel className="mt-10 px-6 py-12 text-center">
          <p className="text-lg font-semibold">Couldn&apos;t load the waitlist</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            {isApiError(error, "NETWORK") ? "You seem to be offline." : "The server didn't answer. It retries on its own every 30 seconds."}
          </p>
          <Button variant="outline" className="mt-6" loading={isValidating} onClick={() => void mutate()}>
            <RefreshCw aria-hidden /> Try again
          </Button>
        </Panel>
      </AdminShell>
    );
  }

  const status = error ? "Refresh failed — showing the last data" : updatedAt ? `Updated ${timeAgo(new Date(updatedAt).toISOString(), now)}` : "Live";

  return (
    <WaitlistView
      data={data}
      now={now}
      actions={
        <>
          <span className="mr-1 inline-flex items-center gap-2 text-[13px] text-muted">
            <LiveDot tone={error ? "hot" : "mint"} /> {status}
          </span>
          <Button variant="outline" size="icon-sm" onClick={() => void mutate()} loading={isValidating} aria-label="Refresh">
            {isValidating ? null : <RefreshCw aria-hidden />}
          </Button>
          <a href="/api/admin/waitlist/export" download className={buttonClasses("primary", "sm")}>
            <Download aria-hidden /> Download CSV
          </a>
        </>
      }
      onInvited={() => void mutate()}
    />
  );
}

/* ------------------------------------------------------------------ view */

export function WaitlistView({
  data,
  now,
  actions,
  onInvited,
}: {
  data: Data;
  now: number;
  actions?: React.ReactNode;
  onInvited?: () => void;
}) {
  const { totals, goal } = data;
  const empty = totals.total === 0;

  return (
    <AdminShell>
      <style>{PRINT_CSS}</style>
      <AdminHeader
        current="waitlist"
        title="Waitlist"
        description={`Founding ${goal}: is the demand real? Sign-ups, the validation scorecard, and what people are waiting for.`}
        actions={actions}
      />

      <div className="mt-8 space-y-10 sm:mt-10 sm:space-y-12">
        <Overview data={data} />
        <Scorecard data={data} />
        {empty ? (
          <EmptyState />
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-3">
              <ChartPanel
                className="lg:col-span-2"
                title="Daily sign-ups"
                description="Last 30 days · IST"
                figure={<Figure value={sum(data.daily)} label="in 30 days" />}
              >
                <DailyColumns data={data.daily} />
                <DailyTable daily={data.daily} />
              </ChartPanel>
              <ChartPanel title="Where they came from" description="Share of all sign-ups">
                <SourceBars data={data} />
              </ChartPanel>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <StoresPanel data={data} />
              <WantedPanel data={data} />
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <SoldOutPanel data={data} />
              <WouldPayPanel data={data} />
              <ReferrersPanel data={data} className="md:col-span-2 lg:col-span-1" />
            </div>

            <RecentSignups rows={data.recent} goal={goal} invitedTotal={totals.invited} now={now} onInvited={onInvited} />
          </>
        )}
      </div>
    </AdminShell>
  );
}

function Figure({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <p className="leading-tight">
      <span className="text-lg font-semibold">{value}</span>
      <span className="block text-xs text-muted">{label}</span>
    </p>
  );
}

/* ------------------------------------------------------------------ overview */

function Overview({ data }: { data: Data }) {
  const { totals, goal } = data;
  const reached = totals.total >= goal;
  const pace = totals.last7d / 7;
  const toGo = Math.max(0, goal - totals.total);
  const daysToGoal = pace > 0 ? Math.ceil(toGo / pace) : null;

  return (
    <StatGrid className="grid-cols-2 lg:grid-cols-4">
      <div className="col-span-2 flex flex-col bg-card p-5 sm:p-6 lg:row-span-2">
        <p className="eyebrow">Founding {goal}</p>
        <p className="mt-3 flex items-baseline gap-2">
          <span className="text-[56px] leading-none font-semibold tracking-[-0.03em]">{totals.total.toLocaleString("en-IN")}</span>
          <span className="text-xl text-muted">/ {goal.toLocaleString("en-IN")} sign-ups</span>
        </p>
        <Meter
          value={totals.total / goal}
          height={10}
          className="mt-5"
          label={`${totals.total} of ${goal} sign-ups (${pct(totals.total, goal)}%)`}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
          {reached ? (
            <span className="inline-flex items-center gap-2">
              <Badge tone="mint">
                <CircleCheck aria-hidden /> Goal reached
              </Badge>
              <span className="text-muted">{totals.total > goal ? `${(totals.total - goal).toLocaleString("en-IN")} over goal` : "Right on target"}</span>
            </span>
          ) : (
            <span className="font-medium">
              {toGo.toLocaleString("en-IN")} to go <span className="font-normal text-muted">· {pct(totals.total, goal)}%</span>
            </span>
          )}
          <span className="text-muted">
            {reached
              ? `${pace.toFixed(1)}/day this week`
              : daysToGoal !== null
                ? `~${plural(daysToGoal, "day")} to goal at this week's pace`
                : "No sign-ups this week yet"}
          </span>
        </div>
      </div>
      <Stat label="Today" value={totals.today.toLocaleString("en-IN")} sub="IST" />
      <Stat label="Last 7 days" value={totals.last7d.toLocaleString("en-IN")} sub={`${pace.toFixed(1)} per day`} />
      <Stat label="Via a friend's link" value={totals.viaReferral.toLocaleString("en-IN")} sub={`${pct(totals.viaReferral, totals.total)}% of sign-ups`} />
      <Stat label="Answered the survey" value={totals.surveyed.toLocaleString("en-IN")} sub={`${pct(totals.surveyed, totals.total)}% of sign-ups`} />
    </StatGrid>
  );
}

/* ------------------------------------------------------------------ scorecard */

function scoreBase(data: Data, key: string): { n: number; noun: string } | null {
  if (key === "referralShare") return { n: data.totals.total, noun: "sign-up" };
  if (key === "soldOutPain") return { n: sum(data.soldOutFrequency), noun: "answer" };
  if (key === "wouldPay") return { n: sum(data.wouldPay), noun: "answer" };
  return null;
}

const fmtScore = (kind: "count" | "ratio", v: number) => (kind === "ratio" ? `${Math.round(v * 100)}%` : v.toLocaleString("en-IN"));

function Scorecard({ data }: { data: Data }) {
  const met = data.scorecard.filter((s) => s.met).length;
  return (
    <Section
      id="scorecard"
      title="Validation scorecard"
      description="The targets agreed before launch. Bars show progress toward each target."
      aside={
        <span className={cn("font-medium", met === data.scorecard.length ? "text-mint-ink" : "text-ink")}>
          {met} of {data.scorecard.length} targets met
        </span>
      }
    >
      <Panel>
        <ul className="divide-y divide-line-soft">
          {data.scorecard.map((s) => {
            const base = scoreBase(data, s.key);
            const small = base !== null && base.n > 0 && base.n < 30;
            const progress = s.target > 0 ? s.actual / s.target : 0;
            return (
              <li
                key={s.key}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 px-5 py-4 sm:px-6 md:grid-cols-[minmax(0,1fr)_minmax(0,220px)_120px_104px] md:gap-x-6"
              >
                <div className="min-w-0">
                  <p className="text-[15px] leading-6 font-medium">{s.label}</p>
                  <p className="text-[13px] leading-[18px] text-muted">
                    {base
                      ? base.n > 0
                        ? `of ${plural(base.n, base.noun)}`
                        : `No ${base.noun}s yet`
                      : s.met
                        ? "Target reached"
                        : `${fmtScore(s.kind, Math.max(0, s.target - s.actual))} to go`}
                    {small ? <span className="text-faint"> · small sample</span> : null}
                  </p>
                </div>
                <div className="justify-self-end md:order-last">
                  {s.met ? (
                    <Badge tone="mint">
                      <CircleCheck aria-hidden /> Met
                    </Badge>
                  ) : (
                    <Badge tone="neutral" className="text-muted">
                      <CircleDashed aria-hidden /> Not met
                    </Badge>
                  )}
                </div>
                <Meter value={progress} label={`${Math.round(Math.min(progress, 1) * 100)}% of the way to the target`} />
                <p className="text-right text-sm whitespace-nowrap tabular-nums">
                  <span className="text-[17px] font-semibold">{fmtScore(s.kind, s.actual)}</span>
                  <span className="text-muted"> / {fmtScore(s.kind, s.target)}</span>
                </p>
              </li>
            );
          })}
        </ul>
      </Panel>
    </Section>
  );
}

/* ------------------------------------------------------------------ charts */

function DailyTable({ daily }: { daily: Data["daily"] }) {
  const days = [...daily].reverse();
  return (
    <details className="group mt-4 border-t border-line-soft pt-3 text-sm print:hidden">
      <summary className="inline-flex min-h-9 cursor-pointer list-none items-center text-[13px] font-medium text-muted hover:text-ink">
        <span className="group-open:hidden">Show as a table</span>
        <span className="hidden group-open:inline">Hide table</span>
      </summary>
      <div className="mt-2 grid grid-cols-2 gap-x-8 sm:grid-cols-3">
        {days.map((d) => (
          <p key={d.date} className="flex justify-between border-b border-line-soft py-1.5 tabular-nums">
            <span className="text-muted">{shortDay(d.date)}</span>
            <Num value={d.count} strong />
          </p>
        ))}
      </div>
    </details>
  );
}

function NoAnswers({ children = "No answers yet" }: { children?: React.ReactNode }) {
  return <p className="rounded-xl bg-paper px-4 py-6 text-center text-sm text-muted">{children}</p>;
}

function SourceBars({ data }: { data: Data }) {
  if (data.sources.length === 0) return <NoAnswers>No sign-ups yet</NoAnswers>;
  const rows: ShareRow[] = data.sources.map((s) => ({ key: s.source, label: sourceLabel(s.source), count: s.count }));
  return <ShareBars rows={rows} total={data.totals.total} />;
}

function StoresPanel({ data }: { data: Data }) {
  const answered = data.stores.filter((s) => s.count > 0).sort((a, b) => b.count - a.count);
  const next = answered.find((s) => !s.supported && s.store !== "other");
  const rows: ShareRow[] = answered.map((s) => ({
    key: s.store,
    label: s.label,
    count: s.count,
    emphasis: !s.supported,
    tag:
      s.store === next?.store ? (
        <Badge tone="volt">Add next</Badge>
      ) : !s.supported && s.store !== "other" ? (
        <span className="text-xs text-faint">not live</span>
      ) : null,
  }));
  return (
    <ChartPanel
      className="lg:col-span-2"
      title="Where they shop"
      description="Share of all sign-ups · pick-many"
      figure={next ? <Figure value={next.label} label={`top store to add · ${next.count}`} /> : undefined}
    >
      {rows.length ? (
        <>
          <p className="-mt-1 mb-4 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-ink" aria-hidden /> Not supported yet
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[#a39c89]" aria-hidden /> Live on AaGaya
            </span>
          </p>
          <ShareBars rows={rows} total={data.totals.total} className="-mb-3.5 space-y-0 sm:columns-2 sm:gap-10 [&>li]:break-inside-avoid [&>li]:pb-3.5" />
        </>
      ) : (
        <NoAnswers />
      )}
    </ChartPanel>
  );
}

function WantedPanel({ data }: { data: Data }) {
  const total = sum(data.wantedDomains);
  return (
    <ChartPanel title="Most-wanted stores" description="Hosts of the links people pasted" figure={total ? <Figure value={total} label="links" /> : undefined}>
      {data.wantedDomains.length ? (
        <ShareBars
          rows={data.wantedDomains.slice(0, 8).map((d) => ({ key: d.domain, label: <span className="font-mono text-[13px]">{d.domain}</span>, count: d.count }))}
          total={total}
        />
      ) : (
        <NoAnswers>Nobody pasted a link yet</NoAnswers>
      )}
    </ChartPanel>
  );
}

function SoldOutPanel({ data }: { data: Data }) {
  const n = sum(data.soldOutFrequency);
  const pain = data.soldOutFrequency.filter((r) => r.value === "often" || r.value === "always").reduce((s, r) => s + r.count, 0);
  return (
    <ChartPanel
      title="Sold-out frequency"
      description={n ? `How often their size sells out · ${plural(n, "answer")}` : "How often their size sells out"}
      figure={n ? <Figure value={`${pct(pain, n)}%`} label="often or always" /> : undefined}
    >
      {n ? (
        <ShareBars
          rows={data.soldOutFrequency.map((r) => ({
            key: r.value,
            label: FREQ_LABEL[r.value] ?? r.value,
            count: r.count,
            emphasis: r.value === "often" || r.value === "always",
          }))}
          total={n}
        />
      ) : (
        <NoAnswers />
      )}
    </ChartPanel>
  );
}

function WouldPayPanel({ data }: { data: Data }) {
  const n = sum(data.wouldPay);
  const yes = data.wouldPay.find((r) => r.value === "yes")?.count ?? 0;
  return (
    <ChartPanel
      title="Would pay ₹49/month"
      description={n ? `For instant alerts · ${plural(n, "answer")}` : "For instant alerts"}
      figure={n ? <Figure value={`${pct(yes, n)}%`} label="said yes" /> : undefined}
    >
      {n ? (
        <ShareBars
          rows={data.wouldPay.map((r) => ({ key: r.value, label: PAY_LABEL[r.value] ?? r.value, count: r.count, emphasis: r.value === "yes" }))}
          total={n}
        />
      ) : (
        <NoAnswers />
      )}
    </ChartPanel>
  );
}

function ReferrersPanel({ data, className }: { data: Data; className?: string }) {
  return (
    <ChartPanel title="Top referrers" description="Friends who joined through their link" className={className}>
      {data.topReferrers.length ? (
        <ol className="-my-2 divide-y divide-line-soft">
          {data.topReferrers.slice(0, 8).map((r, i) => (
            <li key={r.id} className="flex items-center gap-3 py-2.5 text-sm">
              <span className="w-5 shrink-0 text-right text-[13px] text-faint tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.name ?? r.phoneMasked}</span>
                {r.name ? <span className="block text-xs text-muted tabular-nums">{r.phoneMasked}</span> : null}
              </span>
              <span className="shrink-0 tabular-nums">
                <span className="font-semibold">{r.referralCount}</span>
                <span className="text-muted"> {r.referralCount === 1 ? "friend" : "friends"}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <NoAnswers>No referrals yet</NoAnswers>
      )}
    </ChartPanel>
  );
}

/* ------------------------------------------------------------------ recent sign-ups */

function useInvite(onInvited?: () => void) {
  const [invited, setInvited] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const invite = async (row: Recent) => {
    setBusy(row.id);
    setInvited((m) => ({ ...m, [row.id]: new Date().toISOString() }));
    try {
      await api.adminWaitlistInvite(row.id);
      toast(`Marked ${row.name ?? row.phoneMasked} as invited`);
      onInvited?.();
    } catch (err) {
      setInvited((m) => {
        const next = { ...m };
        delete next[row.id];
        return next;
      });
      toast.error("Couldn't mark them invited", { description: isApiError(err, "NETWORK") ? "You seem to be offline." : "Try again in a moment." });
    } finally {
      setBusy(null);
    }
  };
  return { invitedAt: (r: Recent) => r.invitedAt ?? invited[r.id] ?? null, invite, busy };
}

function InviteCell({ row, at, busy, onInvite, now }: { row: Recent; at: string | null; busy: boolean; onInvite: () => void; now: number }) {
  if (at) {
    return (
      <span title={`Invited ${timeAgo(at, now)} · ${formatDateTime(at)}`}>
        <Badge tone="mint" className="print:bg-transparent">
          <Check aria-hidden /> Invited
        </Badge>
      </span>
    );
  }
  return (
    <Button variant="outline" size="sm" className="h-8 px-3 print:hidden" onClick={onInvite} disabled={busy} aria-label={`Invite ${row.name ?? row.phoneMasked}`}>
      Invite
    </Button>
  );
}

const storesText = (ids: string[]) => ids.map((id) => STORE_LABEL.get(id) ?? id).join(", ");

function RecentSignups({
  rows,
  goal,
  invitedTotal,
  now,
  onInvited,
}: {
  rows: Recent[];
  goal: number;
  invitedTotal: number;
  now: number;
  onInvited?: () => void;
}) {
  const { invitedAt, invite, busy } = useInvite(onInvited);
  return (
    <Section
      id="recent"
      title="Recent sign-ups"
      description="Newest 100. “Invite” opens real stores to that number once they log in. It doesn't message them, so tell them yourself."
      aside={`${invitedTotal.toLocaleString("en-IN")} invited`}
    >
      {/* phones: one card-row per person */}
      <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-line bg-card shadow-e1 md:hidden">
        {rows.map((r) => {
          const wants = r.wantedUrl ? hostOf(r.wantedUrl) : null;
          return (
            <li key={r.id} className="px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-medium">
                    <span className={cn("mr-1.5 tabular-nums", r.position <= goal ? "text-ink" : "text-faint")}>#{r.position}</span>
                    {r.name ?? r.phoneMasked}
                  </p>
                  <p className="mt-0.5 text-[13px] text-muted tabular-nums">
                    {r.name ? `${r.phoneMasked} · ` : ""}
                    {timeAgo(r.createdAt, now)} · {sourceLabel(r.source)}
                    {r.referralCount ? ` · ${plural(r.referralCount, "referral")}` : ""}
                  </p>
                </div>
                <InviteCell row={r} at={invitedAt(r)} busy={busy === r.id} onInvite={() => void invite(r)} now={now} />
              </div>
              {r.stores.length || r.soldOutFrequency || r.wouldPay || wants ? (
                <p className="mt-2 text-[13px] leading-5 text-ink/80">
                  {[
                    r.stores.length ? storesText(r.stores) : null,
                    r.soldOutFrequency ? `sold out ${r.soldOutFrequency}` : null,
                    r.wouldPay ? `pay: ${r.wouldPay}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  {wants ? <span className="mt-0.5 block truncate font-mono text-xs text-muted">wants {wants}</span> : null}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      {/* tablet + desktop */}
      <Table
        className="hidden md:block"
        caption="Newest waitlist sign-ups"
        minWidth={960}
        head={
          <tr>
            <th className={cn(th, "w-14 px-3 text-right")}>Pos.</th>
            <th className={cn(th, "px-3")}>Person</th>
            <th className={cn(th, "px-3")}>Joined</th>
            <th className={cn(th, "px-3")}>Source</th>
            <th className={cn(th, "px-3 text-right")}>Refs</th>
            <th className={cn(th, "px-3")}>Shops at</th>
            <th className={cn(th, "px-3")}>Sold out</th>
            <th className={cn(th, "px-3")}>Pay ₹49</th>
            <th className={cn(th, "px-3")}>Waiting for</th>
            <th className={cn(th, "px-3 pr-4 text-right")}>
              <span className="sr-only">Invite</span>
            </th>
          </tr>
        }
      >
        {rows.map((r) => {
          const wants = r.wantedUrl ? hostOf(r.wantedUrl) : null;
          return (
            <tr key={r.id}>
              <td className={cn(td, "px-3 text-right font-medium", r.position <= goal ? "text-ink" : "text-faint")}>#{r.position}</td>
              <td className={cn(td, "px-3")}>
                <span className="block max-w-40 truncate font-medium">{r.name ?? r.phoneMasked}</span>
                {r.name || r.email ? (
                  <span className="block max-w-40 truncate text-xs text-muted">{r.name ? r.phoneMasked : r.email}</span>
                ) : null}
              </td>
              <td className={cn(td, "px-3 whitespace-nowrap text-muted")}>
                <span title={formatDateTime(r.createdAt)}>{timeAgo(r.createdAt, now)}</span>
              </td>
              <td className={cn(td, "px-3")}>
                <Badge tone="neutral">{sourceLabel(r.source)}</Badge>
              </td>
              <td className={cn(td, "px-3 text-right")}>
                <Num value={r.referralCount} strong />
              </td>
              <td className={cn(td, "px-3")}>
                {r.stores.length ? (
                  <span className="block max-w-44 truncate" title={storesText(r.stores)}>
                    {storesText(r.stores)}
                  </span>
                ) : (
                  <span className="text-faint">—</span>
                )}
              </td>
              <td className={cn(td, "px-3 whitespace-nowrap")}>{r.soldOutFrequency ? FREQ_LABEL[r.soldOutFrequency] : <span className="text-faint">—</span>}</td>
              <td className={cn(td, "px-3 whitespace-nowrap", r.wouldPay === "yes" && "font-semibold")}>
                {r.wouldPay ? PAY_LABEL[r.wouldPay] : <span className="text-faint">—</span>}
              </td>
              <td className={cn(td, "px-3")}>
                {r.wantedUrl && wants ? (
                  <a
                    href={r.wantedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={r.wantedUrl}
                    className="block max-w-36 truncate font-mono text-xs text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink"
                  >
                    {wants}
                  </a>
                ) : (
                  <span className="text-faint">—</span>
                )}
              </td>
              <td className={cn(td, "px-3 pr-4 text-right whitespace-nowrap")}>
                <InviteCell row={r} at={invitedAt(r)} busy={busy === r.id} onInvite={() => void invite(r)} now={now} />
              </td>
            </tr>
          );
        })}
      </Table>
    </Section>
  );
}

/* ------------------------------------------------------------------ empty + loading */

function EmptyState() {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/`);
      toast("Landing link copied");
    } catch {
      toast.error("Couldn't copy — it's the site's home page");
    }
  };
  return (
    <Panel className="px-6 py-14 text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-paper-2">
        <Users className="size-5" aria-hidden />
      </span>
      <p className="mt-5 text-lg font-semibold">No sign-ups yet</p>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
        Share the landing link. Sign-ups, survey answers and the links people want land here within 30 seconds.
      </p>
      <Button variant="outline" className="mt-6 print:hidden" onClick={() => void copy()}>
        <Copy aria-hidden /> Copy landing link
      </Button>
    </Panel>
  );
}

export function WaitlistSkeleton() {
  return (
    <AdminShell>
      <div aria-busy="true" aria-label="Loading the waitlist dashboard">
        <Skeleton className="h-11 w-48 rounded-xl" />
        <Skeleton className="mt-6 h-12 w-56" />
        <Skeleton className="mt-3 h-4 w-80 max-w-full" />
        <div className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">
          <div className="col-span-2 h-52 bg-card p-6 lg:row-span-2 lg:h-auto">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-4 h-12 w-40" />
            <Skeleton className="mt-6 h-2.5 w-full rounded-full" />
          </div>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-card p-5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-3 h-7 w-12" />
            </div>
          ))}
        </div>
        <Skeleton className="mt-12 h-6 w-48" />
        <Skeleton className="mt-4 h-64 rounded-2xl" />
        <div className="mt-10 grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-64 rounded-2xl lg:col-span-2" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      </div>
    </AdminShell>
  );
}
