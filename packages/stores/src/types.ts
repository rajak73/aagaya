import type { StoreAdapterId } from "@aagaya/shared";

/**
 * Contract every store adapter implements. Adapters are pure "URL in, snapshot out":
 * no DB, no queues. Both the web app (resolving a pasted link) and the worker
 * (scheduled checks) call them.
 */

/** A store we know about. Seeded into the `stores` table by slug. */
export interface KnownStore {
  slug: string;
  name: string;
  adapter: StoreAdapterId;
  /** Hostname without "www.", e.g. "myntra.com". */
  domain: string;
  logoUrl?: string;
  /** Brand colour used for chips/badges in the UI, e.g. "#ff3f6c". */
  accentColor?: string;
}

/** Result of parsing a pasted link. Two different URLs for the same listing must produce the same externalId. */
export interface ParsedProductUrl {
  adapter: StoreAdapterId;
  /** Store slug from KnownStore (for unknown Shopify domains: the domain with dots replaced by dashes). */
  storeSlug: string;
  /** Hostname without "www.". */
  domain: string;
  /** Stable listing id within the store: Myntra style id, Ajio product code, Shopify handle, demo id. */
  externalId: string;
  /** Clean URL without tracking params; what we store and send users to. */
  canonicalUrl: string;
}

export interface VariantSnapshot {
  /** Stable per-listing variant id (sku id / Shopify variant id / size label if nothing better exists). */
  externalId: string;
  /** Human size label as the store shows it: "UK 9", "M", "32", "Free Size". */
  sizeLabel: string;
  colorLabel?: string | null;
  /** Raw option values, e.g. { Size: "UK 9", Color: "Black" }. */
  optionValues: Record<string, string>;
  inStock: boolean;
  /** Units left, when the store exposes it. */
  stockQty?: number | null;
  pricePaise?: number | null;
  mrpPaise?: number | null;
  /** Display order as on the store (smallest size first). */
  sortOrder: number;
}

export interface ProductSnapshot {
  /**
   * The listing's id as the store reports it. Usually `parsed.externalId`, but it can differ when
   * the requested URL was an alias of a listing: an AJIO size-level link (/p/700189364003) yields
   * the colour-level listing (700189364_black). Key new listings by this id (so all links to one
   * listing converge); when re-checking a stored listing, keep the stored id.
   */
  externalId: string;
  /** Clean URL of the listing (on the store's domain); for an alias, the listing's own URL. */
  canonicalUrl: string;
  title: string;
  brand?: string | null;
  imageUrl?: string | null;
  colorLabel?: string | null;
  currency: "INR";
  /** Listing-level selling price / MRP (lowest across variants if they differ). */
  pricePaise?: number | null;
  mrpPaise?: number | null;
  variants: VariantSnapshot[];
  /** When the upstream response was received. Used to drop stale snapshots. */
  fetchedAt: Date;
}

export interface FetchContext {
  /** Base URL of the demo store API (DEMO_STORE_BASE_URL). Required for the demo adapter. */
  demoStoreBaseUrl?: string;
  /** Optional HTTP(S) proxy URL for store requests. */
  proxyUrl?: string;
  /** Abort after this many ms. Default 15000. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type StoreFetchErrorKind =
  | "not_found" // listing removed / 404
  | "blocked" // bot protection, captcha, 403
  | "rate_limited" // 429
  | "network" // DNS, timeout, connection reset, 5xx
  | "parse" // got a page but couldn't understand it (store changed its markup)
  | "unsupported"; // reachable, but not something we can track (not a Shopify store, non-INR shop)

export class StoreFetchError extends Error {
  readonly kind: StoreFetchErrorKind;
  readonly httpStatus?: number;
  readonly retryable: boolean;

  constructor(kind: StoreFetchErrorKind, message: string, opts: { httpStatus?: number; cause?: unknown } = {}) {
    super(message, { cause: opts.cause });
    this.name = "StoreFetchError";
    this.kind = kind;
    this.httpStatus = opts.httpStatus;
    this.retryable = kind !== "not_found" && kind !== "unsupported";
  }
}

export interface StoreAdapter {
  id: StoreAdapterId;
  /** Return a ParsedProductUrl if this adapter handles the URL, else null. Must not do network I/O. */
  parseUrl(url: URL, ctx?: FetchContext): ParsedProductUrl | null;
  /** Fetch the current state of a listing. Throws StoreFetchError on failure. */
  fetchProduct(parsed: ParsedProductUrl, ctx?: FetchContext): Promise<ProductSnapshot>;
}
