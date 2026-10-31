import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/* Shared building blocks for the admin pages (ops + waitlist). Server-safe: no hooks. */

const TABS = [
  { id: "ops", label: "Ops", href: "/admin" },
  { id: "waitlist", label: "Waitlist", href: "/admin/waitlist" },
] as const;

export type AdminTab = (typeof TABS)[number]["id"];

/** Segmented nav between the admin pages. */
export function AdminNav({ current, className }: { current: AdminTab; className?: string }) {
  return (
    <nav aria-label="Admin" className={cn("inline-flex rounded-xl bg-paper-2 p-1 print:hidden", className)}>
      {TABS.map((t) => {
        const active = t.id === current;
        return (
          <Link
            key={t.id}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex h-9 items-center rounded-lg px-4 text-sm font-semibold transition-colors",
              active ? "bg-card text-ink shadow-e1" : "text-muted hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Page header: nav, Display-M title, one-line description, actions on the right. */
export function AdminHeader({
  current,
  title,
  description,
  actions,
}: {
  current: AdminTab;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <AdminNav current={current} />
        <h1 className="display mt-6 text-[36px] sm:text-5xl">{title}</h1>
        {description ? <p className="mt-2 max-w-xl text-[15px] text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div> : null}
    </header>
  );
}

export function AdminShell({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-6xl px-5 py-8 sm:px-6 sm:py-12 lg:px-8", className)}>{children}</div>;
}

/** A titled block. `aside` sits right of the title (counts, verdicts, small actions). */
export function Section({
  title,
  description,
  aside,
  children,
  className,
  id,
}: {
  title: string;
  description?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("min-w-0", className)}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 id={id} className="text-lg leading-7 font-semibold tracking-[-0.015em]">
            {title}
          </h2>
          {description ? <p className="text-sm text-muted">{description}</p> : null}
        </div>
        {aside ? <div className="text-sm text-muted">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** Card surface for admin panels (prints flat). */
export function Panel({ children, className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cn("surface rounded-2xl print:break-inside-avoid print:shadow-none", className)}>
      {children}
    </div>
  );
}

/** Panel with an inner title row (used where several panels sit in one grid). */
export function ChartPanel({
  title,
  description,
  figure,
  children,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  /** Headline number / finding for the panel, right of the title. */
  figure?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Panel className={cn("flex min-w-0 flex-col p-5 sm:p-6", className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[15px] leading-6 font-semibold tracking-[-0.01em]">{title}</h3>
          {description ? <p className="text-[13px] leading-[18px] text-muted">{description}</p> : null}
        </div>
        {figure ? <div className="shrink-0 text-right">{figure}</div> : null}
      </div>
      <div className="mt-5 flex-1">{children}</div>
    </Panel>
  );
}

/** One stat in a hairline-separated KPI grid. Values use proportional figures (they stand alone). */
export function Stat({
  label,
  value,
  sub,
  tone = "default",
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: "default" | "alert" | "ok";
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col bg-card p-4 sm:p-5", tone === "alert" && "bg-hot-soft/60", className)}>
      <p className={cn("text-[13px] leading-[18px] font-medium text-muted", tone === "alert" && "text-hot-ink")}>{label}</p>
      <p className="mt-2 text-[28px] leading-8 font-semibold tracking-[-0.02em]">{value}</p>
      {sub ? <p className="mt-1 text-xs leading-4 text-faint">{sub}</p> : null}
    </div>
  );
}

/** Grid of <Stat>s separated by hairlines (gap-px on the line colour). */
export function StatGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "grid gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-e1 print:break-inside-avoid print:shadow-none",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Table({
  head,
  children,
  caption,
  minWidth = 420,
  className,
}: {
  head: React.ReactNode;
  children: React.ReactNode;
  caption: string;
  minWidth?: number;
  className?: string;
}) {
  return (
    <div className={cn("relative overflow-x-auto rounded-2xl border border-line bg-card shadow-e1 print:shadow-none", className)}>
      <table className="w-full text-left text-sm" style={{ minWidth }}>
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-line text-[13px] text-muted">{head}</thead>
        <tbody className="divide-y divide-line-soft tabular-nums [&>tr]:transition-colors [&>tr:hover]:bg-paper/60">
          {children}
        </tbody>
      </table>
    </div>
  );
}

export const th = "px-4 py-2.5 font-medium whitespace-nowrap";
export const td = "px-4 py-3 align-middle";

/** A count where zero recedes, so real numbers stand out in a wall of zeros. */
export function Num({ value, strong }: { value: number; strong?: boolean }) {
  return (
    <span className={cn(value === 0 ? "text-faint/70" : strong ? "font-semibold text-ink" : "text-ink")}>
      {value.toLocaleString("en-IN")}
    </span>
  );
}

/** Shown to logged-in non-admins on admin URLs. */
export function AdminOnly() {
  return (
    <div className="mx-auto w-full max-w-md px-5 py-24 text-center">
      <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-paper-2 text-ink">
        <ShieldAlert className="size-6" aria-hidden />
      </span>
      <h1 className="display mt-6 text-[36px] sm:text-5xl">Admins only</h1>
      <p className="mt-3 text-[15px] text-muted">This page is for the AaGaya team. Your watchlist is this way.</p>
      <LinkButton href="/dashboard" variant="primary" className="mt-7">
        My watchlist
      </LinkButton>
    </div>
  );
}
