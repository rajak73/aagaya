import { isIP } from "node:net";
import { KNOWN_STORES, type KnownStore, type ParsedProductUrl } from "@aagaya/stores";
import { demoStoreBaseUrl } from "./config";

/**
 * v1 tracks catalog stores only: KNOWN_STORES plus our demo store. Links from any other domain are
 * refused (UNSUPPORTED_STORE) before a store row is created or anything is fetched, and recorded
 * as demand (see store-demand.ts).
 */

/** Lower-case hostname without a trailing dot or a leading "www.". */
export const normalizeHost = (hostname: string) => hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");

const isHostOf = (host: string, domain: string) => {
  const h = normalizeHost(host);
  return h === domain || h.endsWith(`.${domain}`);
};

/** Demo store host incl. port, as the demo adapter and the seed store it ("localhost:3000"). */
function demoHost(): string | null {
  try {
    return new URL(demoStoreBaseUrl()).host.toLowerCase();
  } catch {
    return null;
  }
}

/** The catalog entry a parsed listing belongs to, or null if its store isn't in the catalog. */
export function catalogStoreFor(parsed: ParsedProductUrl): KnownStore | null {
  if (parsed.adapter === "demo") return null;
  return KNOWN_STORES.find((k) => k.slug === parsed.storeSlug && k.adapter === parsed.adapter && k.domain === parsed.domain) ?? null;
}

export const isCatalogListing = (parsed: ParsedProductUrl) => parsed.adapter === "demo" || catalogStoreFor(parsed) !== null;

/** Share-link hosts of catalog stores: a link here that didn't expand to a product is still "theirs". */
const STORE_SHORTLINK_HOSTS: Record<string, string> = { "myntr.it": "myntra", "ajiio.in": "ajio" };

/** Generic shorteners: where they lead is unknown, so they say nothing about store demand. */
const GENERIC_SHORTLINK_HOSTS = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl", "rb.gy", "cutt.ly", "is.gd"]);

export const DEMO_STORE_NAME = "AaGaya Demo Store";

/** Store name for a URL on a catalog store (or the demo store), whatever page it is. */
export function catalogStoreNameForUrl(url: URL): string | null {
  if (demoHost() && url.host.toLowerCase() === demoHost()) return DEMO_STORE_NAME;
  const host = normalizeHost(url.hostname);
  const viaShortlink = STORE_SHORTLINK_HOSTS[host];
  const known = viaShortlink
    ? KNOWN_STORES.find((k) => k.slug === viaShortlink)
    : KNOWN_STORES.find((k) => isHostOf(host, k.domain));
  return known?.name ?? null;
}

export const isGenericShortlink = (url: URL) => GENERIC_SHORTLINK_HOSTS.has(normalizeHost(url.hostname));

/** A domain worth recording as demand: a public-looking DNS name, not an IP or internal host. */
export function demandDomain(hostname: string): string | null {
  const h = normalizeHost(hostname);
  if (h.length > 253 || !h.includes(".") || isIP(h.replace(/^\[|\]$/g, ""))) return null;
  if (!/^[a-z0-9.-]+$/.test(h)) return null;
  if (/\.(local|localhost|internal|intranet|lan|home|corp|test|example|invalid|arpa)$/.test(h)) return null;
  return h;
}
