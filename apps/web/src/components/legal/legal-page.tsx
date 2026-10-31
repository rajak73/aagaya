import Link from "next/link";
import { ArrowRight, ChevronDown } from "lucide-react";
import { SectionLabel } from "@/components/ui/bits";
import { formatLegalDate, LEGAL, mailto } from "@/lib/legal";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ prose bits (server-safe) */

export function P({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={className}>{children}</p>;
}

/** Bullet list with small ink dots (system: lists). */
export function List({ children, className }: { children: React.ReactNode; className?: string }) {
  return <ul className={cn("space-y-2.5", className)}>{children}</ul>;
}

export function Item({ children, title }: { children: React.ReactNode; title?: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-[10px] size-1.5 shrink-0 rounded-full bg-ink/70" aria-hidden />
      <span className="min-w-0">
        {title ? <b className="font-semibold text-ink">{title} </b> : null}
        {children}
      </span>
    </li>
  );
}

const linkCls = "font-medium text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink";

/** Internal (Next Link) or mailto/external link in body copy. */
export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  if (href.startsWith("/")) {
    return (
      <Link href={href} className={linkCls}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={cn(linkCls, "break-words")}>
      {children}
    </a>
  );
}

export function Email({ address = LEGAL.contactEmail, subject }: { address?: string; subject?: string }) {
  return <TextLink href={mailto(address, subject)}>{address}</TextLink>;
}

/** Grievance Officer card: who to complain to and how fast we answer. */
export function GrievanceCard() {
  const g = LEGAL.grievanceOfficer;
  return (
    <div className="surface rounded-2xl p-5 sm:p-6">
      <p className="text-[15px] font-semibold text-ink">Grievance Officer</p>
      <dl className="mt-3 space-y-3 text-[15px] leading-6">
        {[
          { k: "Name", v: g.name },
          { k: "Email", v: <Email address={g.email} subject="Grievance" /> },
          ...(LEGAL.address ? [{ k: "Address", v: LEGAL.address }] : []),
          {
            k: "Response",
            v: `We acknowledge within ${LEGAL.grievanceAcknowledgeHours} hours and resolve within ${LEGAL.grievanceResolutionDays} days.`,
          },
        ].map(({ k, v }) => (
          <div key={k} className="sm:grid sm:grid-cols-[120px_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[13px] text-muted sm:text-[15px]">{k}</dt>
            <dd className="text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------------ page */

export interface LegalSection {
  id: string;
  title: string;
  body: React.ReactNode;
}

/**
 * Reading layout for /privacy and /terms: title, "In short" summary, table of contents (sticky
 * sidebar from lg, a collapsible list on phones), numbered sections with anchors.
 */
export function LegalPage({
  eyebrow,
  title,
  intro,
  summary,
  sections,
  related,
}: {
  eyebrow: string;
  title: string;
  intro: React.ReactNode;
  summary: React.ReactNode[];
  sections: LegalSection[];
  related: { href: string; label: string; body: string };
}) {
  const toc = (
    <ol className="space-y-0.5">
      {sections.map((s, i) => (
        <li key={s.id}>
          <a
            href={`#${s.id}`}
            className="group flex min-h-9 items-baseline gap-3 rounded-lg py-1.5 text-sm leading-5 text-muted transition-colors hover:text-ink"
          >
            <span className="w-5 shrink-0 font-mono text-[12px] text-faint tabular-nums group-hover:text-muted">
              {String(i + 1).padStart(2, "0")}
            </span>
            {s.title}
          </a>
        </li>
      ))}
    </ol>
  );

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pt-10 pb-16 sm:px-6 sm:pt-16 sm:pb-24 lg:px-8">
      <header className="max-w-3xl">
        <SectionLabel>{eyebrow}</SectionLabel>
        <h1 className="display mt-3 text-[40px] sm:text-5xl">{title}</h1>
        <p className="mt-3 text-[13px] text-muted">
          Last updated <time dateTime={LEGAL.lastUpdated}>{formatLegalDate(LEGAL.lastUpdated)}</time>
        </p>
        <div className="mt-5 max-w-[68ch] text-[17px] leading-[26px] text-ink/75">{intro}</div>
      </header>

      <div className="mt-10 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-16">
        <aside className="hidden lg:block" aria-label="On this page">
          <nav className="sticky top-24">
            <p className="eyebrow mb-3">On this page</p>
            {toc}
          </nav>
        </aside>

        <div className="min-w-0 max-w-3xl">
          <section aria-labelledby="in-short" className="surface rounded-2xl p-5 sm:p-6">
            <h2 id="in-short" className="text-[15px] font-semibold">
              In short
            </h2>
            <List className="mt-3 text-[15px] leading-6 text-ink/80">
              {summary.map((s, i) => (
                <Item key={i}>{s}</Item>
              ))}
            </List>
          </section>

          <details className="group mt-4 rounded-2xl border border-line lg:hidden">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 text-[15px] font-semibold">
              On this page
              <ChevronDown className="size-4 text-muted transition-transform duration-200 group-open:rotate-180" aria-hidden />
            </summary>
            <nav aria-label="On this page" className="border-t border-line px-5 py-3">
              {toc}
            </nav>
          </details>

          <div className="mt-10 sm:mt-12">
            {sections.map((s, i) => (
              <section
                key={s.id}
                id={s.id}
                aria-labelledby={`${s.id}-title`}
                className="scroll-mt-24 border-t border-line pt-8 pb-2 first:border-t-0 first:pt-0 [&+section]:mt-8"
              >
                <h2 id={`${s.id}-title`} className="flex items-baseline gap-3 text-xl leading-7 font-semibold tracking-[-0.015em]">
                  <span className="w-6 shrink-0 font-mono text-[13px] font-medium text-faint tabular-nums" aria-hidden>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <a href={`#${s.id}`} className="hover:underline hover:decoration-ink/25 hover:underline-offset-4">
                    {s.title}
                  </a>
                </h2>
                <div className="mt-3 max-w-[68ch] space-y-4 text-base leading-[26px] text-ink/80 sm:pl-9">{s.body}</div>
              </section>
            ))}
          </div>

          <div className="mt-12 grid gap-3 border-t border-line pt-8 sm:grid-cols-2">
            <Link href={related.href} className="surface group flex items-center gap-4 rounded-2xl p-5 transition-shadow hover:shadow-e2">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{related.label}</span>
                <span className="block text-[13px] leading-[18px] text-muted">{related.body}</span>
              </span>
              <ArrowRight className="size-5 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
            </Link>
            <a href={mailto(LEGAL.contactEmail)} className="surface group flex items-center gap-4 rounded-2xl p-5 transition-shadow hover:shadow-e2">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">Questions?</span>
                <span className="block truncate text-[13px] leading-[18px] text-muted">Email {LEGAL.contactEmail}</span>
              </span>
              <ArrowRight className="size-5 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
