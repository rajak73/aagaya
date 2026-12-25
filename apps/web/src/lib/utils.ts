import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
}

const rtf = new Intl.RelativeTimeFormat("en-IN", { numeric: "auto", style: "short" });

/** "2 min ago", "yesterday", "in 3 hr". Pass `now` to keep server/client renders in sync. */
export function timeAgo(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "never";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const diffSec = Math.round((t - now) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 45) return "just now";
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(diffSec / 3600), "hour");
  if (abs < 86_400 * 30) return rtf.format(Math.round(diffSec / 86_400), "day");
  if (abs < 86_400 * 365) return rtf.format(Math.round(diffSec / (86_400 * 30)), "month");
  return rtf.format(Math.round(diffSec / (86_400 * 365)), "year");
}

// Pinned to IST: the server may run in UTC, and server and browser must print the same thing
// (hydration). Our users are in India anyway.
const TZ = "Asia/Kolkata";
const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: TZ });
const dateTimeFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: TZ,
});
const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TZ });

export const formatDate = (iso: string) => dateFmt.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTimeFmt.format(new Date(iso));
export const formatTime = (iso: string) => timeFmt.format(new Date(iso));

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  webpush: "Web push",
  email: "Email",
  inapp: "In-app",
};
export const channelLabel = (c: string) => CHANNEL_LABELS[c] ?? c;

export function compactNumber(n: number): string {
  if (n < 1000) return n.toLocaleString("en-IN");
  return new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

const NEXT_BASE = "https://x.invalid";

/**
 * Only allow same-site relative redirects (?next=/dashboard). The value is parsed as a URL against
 * a dummy origin and must stay on it, so "//evil.com", "/\\evil.com", "/\t/evil.com" (URL parsers
 * drop tabs/newlines) and absolute URLs all fall back. Returns a normalised path+query+hash.
 */
export function safeNext(next: string | string[] | undefined | null, fallback = "/dashboard"): string {
  const v = Array.isArray(next) ? next[0] : next;
  if (typeof v !== "string" || !v.startsWith("/") || v.length > 2000) return fallback;
  // Control characters (incl. tab / CR / LF) and backslashes have no business in a path.
  if (/[\u0000-\u001f\u007f\\]/.test(v)) return fallback;
  let url: URL;
  try {
    url = new URL(v, NEXT_BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== NEXT_BASE) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** First value of a search param. */
export function firstParam(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** Store image URLs can be protocol-relative or relative (demo store); make them usable in <img>. */
export function imageSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("//")) return `https:${url}`;
  return url;
}

export function trackHref(url: string, variantIds?: number[]) {
  const q = new URLSearchParams({ url });
  if (variantIds?.length) q.set("variants", variantIds.join(","));
  return `/track?${q.toString()}`;
}

/** Pulls the first http(s) link out of pasted share text ("Check this out on Myntra! https://…"). */
export function extractUrl(text: string): string {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  return (m ? m[0] : text).trim();
}
