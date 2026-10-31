import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "volt" | "outline" | "ghost" | "danger" | "dark-outline" | "whatsapp";
type Size = "sm" | "md" | "lg" | "xl" | "icon" | "icon-sm";

const base =
  "relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-semibold tracking-[-0.005em] transition-[transform,box-shadow,background-color,color,border-color] duration-150 ease-out [&_svg]:shrink-0 " +
  "disabled:pointer-events-none aria-disabled:pointer-events-none";

/** Neutral disabled look shared by the filled variants: no lip, no colour, still legible. */
const filledDisabled =
  "disabled:border-transparent disabled:bg-paper-2 disabled:text-muted disabled:shadow-none aria-disabled:border-transparent aria-disabled:bg-paper-2 aria-disabled:text-muted aria-disabled:shadow-none";

const variants: Record<Variant, string> = {
  // The conversion CTA (one per view): volt keycap with an ink lip that collapses on press.
  volt: cn(
    "border-2 border-ink bg-volt text-ink shadow-key hover:bg-volt-2 active:translate-y-[3px] active:shadow-none",
    filledDisabled,
  ),
  primary: cn("border-2 border-ink bg-ink text-paper hover:bg-ink-3 active:scale-[0.98]", filledDisabled),
  outline:
    "border border-line-strong bg-card text-ink shadow-e1 hover:border-ink/40 hover:bg-white active:scale-[0.98] active:bg-paper disabled:border-line disabled:text-muted disabled:shadow-none aria-disabled:border-line aria-disabled:text-muted aria-disabled:shadow-none",
  danger: cn("border-2 border-ink bg-hot text-ink hover:brightness-95 active:scale-[0.98]", filledDisabled),
  ghost: "text-ink hover:bg-ink/[0.06] active:bg-ink/10 disabled:opacity-50 aria-disabled:opacity-50",
  "dark-outline":
    "border border-paper/25 text-paper hover:border-paper/60 hover:bg-paper/5 active:bg-paper/10 disabled:opacity-50",
  // WhatsApp actions only (share).
  whatsapp: cn(
    "border-2 border-[#0b5f54] bg-wa text-[#052e27] shadow-[0_3px_0_0_#0b5f54] hover:brightness-[1.03] active:translate-y-[3px] active:shadow-none",
    filledDisabled,
  ),
};

const sizes: Record<Size, string> = {
  sm: "h-9 rounded-xl px-3.5 text-sm [&_svg]:size-4",
  md: "h-11 rounded-xl px-5 text-[15px] [&_svg]:size-4",
  lg: "h-12 rounded-xl px-6 text-base [&_svg]:size-5",
  xl: "h-14 rounded-2xl px-7 text-[17px] [&_svg]:size-5",
  icon: "size-11 rounded-xl [&_svg]:size-5",
  "icon-sm": "size-9 rounded-xl [&_svg]:size-4",
};

export function buttonClasses(variant: Variant = "primary", size: Size = "md", className?: string, loading?: boolean) {
  return cn(
    base,
    variants[variant],
    // While loading the button is disabled but keeps its colour; the spinner replaces any trailing icon.
    loading && "disabled:opacity-100 [&>svg:not(:first-child)]:hidden",
    loading && (variant === "volt" || variant === "primary" || variant === "danger" || variant === "whatsapp") && loadingKeep[variant],
    sizes[size],
    className,
  );
}

const loadingKeep: Partial<Record<Variant, string>> = {
  volt: "disabled:border-ink disabled:bg-volt disabled:text-ink",
  primary: "disabled:border-ink disabled:bg-ink disabled:text-paper",
  danger: "disabled:border-ink disabled:bg-hot disabled:text-ink",
  whatsapp: "disabled:border-[#0b5f54] disabled:bg-wa disabled:text-[#052e27]",
};

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
};

export function Button({ variant, size, loading, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses(variant, size, className, loading)}
    >
      {loading ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
      {children}
    </button>
  );
}

type LinkButtonProps = React.ComponentProps<typeof Link> & { variant?: Variant; size?: Size };

export function LinkButton({ variant, size, className, ...rest }: LinkButtonProps) {
  return <Link {...rest} className={buttonClasses(variant, size, className)} />;
}

/** For outbound tracking links (Buy now): plain <a>, never prefetched. */
export function AnchorButton({
  variant,
  size,
  className,
  ...rest
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: Variant; size?: Size }) {
  return <a {...rest} className={buttonClasses(variant, size, className)} />;
}
