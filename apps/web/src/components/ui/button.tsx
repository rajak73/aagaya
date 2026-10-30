import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "volt" | "outline" | "ghost" | "danger" | "dark-outline";
type Size = "sm" | "md" | "lg" | "xl" | "icon";

const base =
  "relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-semibold transition-[transform,box-shadow,background-color,color,border-color] duration-150 ease-out disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50";

/** Sticker-press feel: hard offset shadow that collapses as the button is pushed in. */
const press =
  "border-2 border-ink shadow-hard hover:-translate-x-px hover:-translate-y-px hover:shadow-[5px_5px_0_0_var(--color-ink)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-[1px_1px_0_0_var(--color-ink)]";

const variants: Record<Variant, string> = {
  primary: cn(press, "bg-ink text-paper hover:bg-ink-2"),
  volt: cn(press, "bg-volt text-ink hover:bg-volt-2"),
  outline: cn(press, "bg-card text-ink hover:bg-paper"),
  danger: cn(press, "bg-hot text-ink hover:brightness-95"),
  ghost: "rounded-xl text-ink hover:bg-ink/[0.06] active:bg-ink/10",
  "dark-outline": "border-2 border-paper/25 text-paper hover:border-paper/60 hover:bg-paper/5 active:bg-paper/10",
};

const sizes: Record<Size, string> = {
  sm: "h-9 rounded-xl px-3.5 text-sm",
  md: "h-11 rounded-xl px-5 text-[15px]",
  lg: "h-13 rounded-2xl px-6 text-base",
  xl: "h-15 rounded-2xl px-7 text-lg",
  icon: "size-11 rounded-xl",
};

export function buttonClasses(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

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
      className={buttonClasses(variant, size, className)}
    >
      {loading ? <LoaderCircle aria-hidden className="size-[1.1em] animate-spin" /> : null}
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
