import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Rotated sticker label: the brand's signature "tag". At most one per page, on hero or
 * celebration moments (docs/design/system.md).
 */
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
        "inline-flex items-center gap-1.5 rounded-md border-2 px-2 py-0.5 text-xs font-bold tracking-wide uppercase shadow-hard-sm",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A "live" dot. `pulse` adds the restock ring: use it on one dot per view at most. */
export function LiveDot({
  className,
  tone = "volt",
  pulse = false,
}: {
  className?: string;
  tone?: "volt" | "mint" | "hot";
  pulse?: boolean;
}) {
  const color = tone === "volt" ? "bg-volt" : tone === "mint" ? "bg-mint" : "bg-hot";
  return (
    <span className={cn("relative inline-flex size-2 shrink-0", className)} aria-hidden>
      {pulse ? <span className={cn("absolute inset-0 rounded-full animate-pulse-ring", color)} /> : null}
      <span className={cn("relative inline-flex size-2 rounded-full", color, tone === "volt" && "ring-1 ring-ink/40")} />
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton", className)} />;
}

/** Section label (eyebrow): one per section, above the title. */
export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("eyebrow", className)}>{children}</p>;
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cn("surface rounded-2xl", className)}>
      {children}
    </div>
  );
}

const BADGE_TONES = {
  neutral: "bg-paper-2 text-ink",
  ink: "bg-ink text-paper",
  volt: "bg-volt text-ink",
  mint: "bg-mint-soft text-mint-ink",
  hot: "bg-hot-soft text-hot-ink",
  outline: "border border-line-strong text-muted",
} as const;

/** Small status label. No borders (except `outline`), no rotation. */
export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: keyof typeof BADGE_TONES;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center gap-1 rounded-md px-2 text-xs font-semibold whitespace-nowrap [&_svg]:size-3.5",
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Toggle chip (filters, survey answers). Pressed = ink border + volt fill + check. */
export function Chip({
  pressed,
  onClick,
  children,
  className,
  disabled,
  size = "md",
  ...rest
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  pressed: boolean;
  onClick: () => void;
  size?: "sm" | "md";
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      disabled={disabled}
      {...rest}
      className={cn(
        "relative inline-flex items-center justify-center gap-1.5 rounded-full border font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] disabled:opacity-50",
        size === "md" ? "h-10 px-4 text-[14px]" : "h-9 px-3.5 text-[13px]",
        pressed ? "border-ink bg-volt text-ink" : "border-line-strong bg-card text-ink hover:border-ink/40",
        className,
      )}
    >
      {children}
      {/* Corner check: a non-colour cue that doesn't change the chip's width (no reflow on tap). */}
      {pressed ? (
        <span className="absolute -top-1.5 -right-1 grid size-[18px] place-items-center rounded-full bg-ink text-volt ring-2 ring-card" aria-hidden>
          <Check className="size-3" strokeWidth={3.5} />
        </span>
      ) : null}
    </button>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-md border border-line bg-paper px-1.5 py-0.5 font-mono text-[11px] text-muted">{children}</kbd>
  );
}
