import { cn } from "@/lib/utils";

/** Rotated sticker label with a hard shadow — the brand's signature "tag". */
export function Sticker({
  children,
  className,
  tone = "volt",
  rotate = -3,
}: {
  children: React.ReactNode;
  className?: string;
  tone?: "volt" | "ink" | "paper" | "hot" | "mint";
  rotate?: number;
}) {
  const tones = {
    volt: "bg-volt text-ink border-ink",
    ink: "bg-ink text-volt border-ink",
    paper: "bg-card text-ink border-ink",
    hot: "bg-hot text-ink border-ink",
    mint: "bg-mint-soft text-mint-ink border-ink",
  } as const;
  return (
    <span
      style={{ rotate: `${rotate}deg` }}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg border-2 px-2.5 py-1 text-xs font-bold tracking-wide uppercase shadow-hard-sm",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A pulsing "live" dot (restock pulse). */
export function LiveDot({ className, tone = "volt" }: { className?: string; tone?: "volt" | "mint" | "hot" }) {
  const color = tone === "volt" ? "bg-volt" : tone === "mint" ? "bg-mint" : "bg-hot";
  return (
    <span className={cn("relative inline-flex size-2.5", className)} aria-hidden>
      <span className={cn("absolute inset-0 rounded-full animate-pulse-ring", color)} />
      <span className={cn("relative inline-flex size-2.5 rounded-full ring-2 ring-ink/80", color)} />
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton", className)} />;
}

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("font-mono text-[11px] font-medium tracking-[0.18em] text-muted uppercase", className)}>{children}</p>
  );
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cn("rounded-3xl border-2 border-ink bg-card shadow-hard", className)}>
      {children}
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-md border border-line bg-paper px-1.5 py-0.5 font-mono text-[11px] text-muted">{children}</kbd>
  );
}
