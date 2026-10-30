"use client";

import { useState } from "react";
import { discountPercent, formatPaise } from "@aagaya/shared";
import type { StoreDTO } from "@/lib/contracts";
import { storeColors, storeInitials } from "@/lib/stores";
import { cn, imageSrc } from "@/lib/utils";

export function StoreBadge({
  store,
  className,
  size = "sm",
}: {
  store: Pick<StoreDTO, "name" | "accentColor">;
  className?: string;
  size?: "xs" | "sm";
}) {
  const { bg, fg } = storeColors(store.accentColor);
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border-2 border-ink font-bold whitespace-nowrap",
        size === "xs" ? "py-0.5 pr-2 pl-0.5 text-[11px]" : "py-0.5 pr-2.5 pl-0.5 text-xs",
        "bg-card",
        className,
      )}
    >
      <span
        className={cn("grid shrink-0 place-items-center rounded-full font-black", size === "xs" ? "size-4 text-[8px]" : "size-5 text-[9px]")}
        style={{ backgroundColor: bg, color: fg }}
        aria-hidden
      >
        {storeInitials(store.name)}
      </span>
      <span className="truncate">{store.name}</span>
    </span>
  );
}

export function Price({
  pricePaise,
  mrpPaise,
  className,
  size = "md",
}: {
  pricePaise: number | null;
  mrpPaise: number | null;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  if (pricePaise === null) return <span className={cn("text-sm text-muted", className)}>Price not listed</span>;
  const off = discountPercent(pricePaise, mrpPaise);
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-2 gap-y-1", className)}>
      <span
        className={cn(
          "font-bold tracking-tight tabular-nums",
          size === "lg" ? "text-3xl" : size === "md" ? "text-xl" : "text-base",
        )}
      >
        {formatPaise(pricePaise)}
      </span>
      {off ? (
        <>
          <span className={cn("text-muted line-through tabular-nums", size === "sm" ? "text-xs" : "text-sm")}>
            <span className="sr-only">MRP </span>
            {formatPaise(mrpPaise)}
          </span>
          <span
            className={cn(
              "rounded-md border-2 border-ink bg-volt px-1.5 font-bold text-ink",
              size === "sm" ? "text-[10px]" : "text-xs",
            )}
          >
            {off}% OFF
          </span>
        </>
      ) : null}
    </span>
  );
}

/** Store CDN images vary wildly; plain <img> with a graceful fallback. */
export function ProductImage({
  src,
  alt,
  className,
  imgClassName,
  eager,
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  imgClassName?: string;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const url = imageSrc(src);
  return (
    <div className={cn("relative overflow-hidden bg-paper-2", className)}>
      {url && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={cn("size-full object-cover", imgClassName)}
        />
      ) : (
        <div className="grid size-full place-items-center bg-stripes text-faint" role="img" aria-label={alt}>
          <svg viewBox="0 0 48 48" className="size-1/3 max-w-16" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
            <path d="M6 30c8 0 12-6 16-12l6 4c3 2 6 3 10 3 3 0 4 2 4 5v3H6z" strokeLinejoin="round" />
            <path d="M6 35h36" strokeLinecap="round" />
          </svg>
        </div>
      )}
    </div>
  );
}
