import Link from "next/link";
import { cn } from "@/lib/utils";

/** The mark: a volt tag with a chunky "A" and a notification dot. Same geometry as app/icon.svg. */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("size-9", className)} role={title ? "img" : undefined} aria-hidden={title ? undefined : true}>
      {title ? <title>{title}</title> : null}
      <rect x="6" y="7" width="38" height="38" rx="11" fill="#121210" />
      <rect x="3" y="4" width="38" height="38" rx="11" fill="#c6ff3d" stroke="#121210" strokeWidth="2.5" />
      <path
        fillRule="evenodd"
        d="M10.5 34.5 18.6 11.5h6.8l8.1 23h-6.4l-1.3-4.2h-7.6l-1.3 4.2zm9.2-9.3h4.6L22 17.6z"
        fill="#121210"
      />
      <circle cx="38" cy="8" r="6" fill="#ff5a36" stroke="#121210" strokeWidth="2.5" />
    </svg>
  );
}

export function Logo({ className, href = "/", tone = "ink" }: { className?: string; href?: string; tone?: "ink" | "paper" }) {
  return (
    <Link
      href={href}
      className={cn("group inline-flex items-center gap-2 rounded-xl", className)}
      aria-label="AaGaya home"
    >
      <LogoMark className="size-9 transition-transform duration-300 group-hover:-rotate-6 group-active:scale-90" />
      <span className={cn("display text-[26px] leading-none normal-case", tone === "paper" ? "text-paper" : "text-ink")}>
        AaGaya
      </span>
    </Link>
  );
}
