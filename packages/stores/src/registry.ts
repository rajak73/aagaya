import type { StoreAdapterId } from "@aagaya/shared";
import { ajio } from "./adapters/ajio";
import { demo } from "./adapters/demo";
import { myntra } from "./adapters/myntra";
import { shopify } from "./adapters/shopify";
import { sanitizeSnapshot } from "./sanitize";
import { extractUrls, nestedUrls } from "./url";
import type { FetchContext, ParsedProductUrl, ProductSnapshot, StoreAdapter } from "./types";

export { KNOWN_STORES } from "./catalog";

const ADAPTERS: Record<StoreAdapterId, StoreAdapter> = { myntra, ajio, shopify, demo };

// Specific hosts first; Shopify accepts any domain with a /products/<handle> path, so it goes last.
const PARSE_ORDER: StoreAdapter[] = [demo, myntra, ajio, shopify];

/** Wrapper URLs (affiliate trackers, redirectors) are unwrapped this many levels deep. */
const MAX_NESTING = 2;

export function getAdapter(id: StoreAdapterId): StoreAdapter {
  const adapter = ADAPTERS[id];
  if (!adapter) throw new Error(`unknown store adapter "${id}"`);
  return adapter;
}

/**
 * Parse any pasted text (may contain extra words or a share message) into a listing reference.
 * Returns null if no supported store link is found. No network I/O.
 *
 * Takes the first URL in the text that belongs to a supported store, tolerating a missing scheme,
 * www./m. hosts, tracking params and redirect wrappers that carry the store URL in a query param.
 */
export function parseProductUrl(input: string, ctx?: FetchContext): ParsedProductUrl | null {
  for (const url of extractUrls(input)) {
    const parsed = parseUrl(url, ctx);
    if (parsed) return parsed;
  }
  return null;
}

/** Match a single URL against every adapter, then any URLs nested in its query string. */
export function parseUrl(url: URL, ctx?: FetchContext, depth = 0): ParsedProductUrl | null {
  for (const adapter of PARSE_ORDER) {
    const parsed = adapter.parseUrl(url, ctx);
    if (parsed) return parsed;
  }
  if (depth < MAX_NESTING) {
    for (const inner of nestedUrls(url)) {
      const parsed = parseUrl(inner, ctx, depth + 1);
      if (parsed) return parsed;
    }
  }
  return null;
}

/**
 * Fetch a listing snapshot through its adapter. Throws StoreFetchError.
 * Only needs the fields persisted in the DB (adapter, storeSlug, domain, externalId, canonicalUrl).
 *
 * Every snapshot passes sanitizeSnapshot (variant count, string lengths, canonical URL on the store's
 * domain, http(s) image), whatever the adapter.
 *
 * `snapshot.externalId` is the listing's id as the store reports it, which can differ from
 * `parsed.externalId`: an AJIO size-level link (/p/700189364003) returns its colour-level listing
 * (700189364_black, with that canonicalUrl). Resolving a pasted link should key the listing by the
 * snapshot's id so every link to one listing converges; re-checking a stored listing keeps the stored id.
 */
export async function fetchProduct(parsed: ParsedProductUrl, ctx?: FetchContext): Promise<ProductSnapshot> {
  const snapshot = await getAdapter(parsed.adapter).fetchProduct(parsed, ctx);
  return sanitizeSnapshot(snapshot, parsed);
}
