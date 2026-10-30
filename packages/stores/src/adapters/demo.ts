import { MAX_JSON_BYTES, httpGet } from "../http";
import { arr, isObject, num, str } from "../json";
import { decodeSegment, normalizeHost } from "../url";
import {
  StoreFetchError,
  type FetchContext,
  type ParsedProductUrl,
  type ProductSnapshot,
  type StoreAdapter,
  type VariantSnapshot,
} from "../types";

/**
 * Our built-in demo store, served by the web app. Listing pages live at
 * `${DEMO_STORE_BASE_URL}/demo-store/p/<id>`; data comes from GET /api/demo-store/products/<id>
 * (DemoProductDTO in apps/web/src/lib/contracts.ts, re-declared here so stores never imports the web app).
 */

interface DemoSize {
  label: string;
  inStock: boolean;
  qty: number;
}

interface DemoProduct {
  id: string;
  title: string;
  brand: string | null;
  imageUrl: string;
  colorLabel: string | null;
  pricePaise: number;
  mrpPaise: number;
  sizes: DemoSize[];
}

const LISTING_PREFIX = "/demo-store/p/";
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

export const demo: StoreAdapter = {
  id: "demo",
  parseUrl: parseDemoUrl,
  fetchProduct: fetchDemoProduct,
};

export function parseDemoUrl(url: URL, ctx?: FetchContext): ParsedProductUrl | null {
  const base = demoBase(ctx?.demoStoreBaseUrl);
  if (!base || normalizeHost(url.host) !== normalizeHost(base.url.host)) return null;
  const prefix = base.path + LISTING_PREFIX;
  if (!url.pathname.startsWith(prefix)) return null;
  const id = decodeSegment(url.pathname.slice(prefix.length).replace(/\/+$/, ""));
  if (!ID.test(id)) return null;
  return {
    adapter: "demo",
    storeSlug: "demo",
    // Same value the seed stores for the demo store (host incl. port).
    domain: base.url.host,
    externalId: id,
    canonicalUrl: `${base.origin}${prefix}${id}`,
  };
}

export async function fetchDemoProduct(parsed: ParsedProductUrl, ctx?: FetchContext): Promise<ProductSnapshot> {
  const base = demoBase(ctx?.demoStoreBaseUrl) ?? baseFromCanonical(parsed.canonicalUrl);
  if (!base) throw new StoreFetchError("parse", "demo store base URL is not configured (DEMO_STORE_BASE_URL)");
  const res = await httpGet(`${base.origin}${base.path}/api/demo-store/products/${encodeURIComponent(parsed.externalId)}`, ctx, {
    profile: "api",
    useProxy: false,
    // Our own server at DEMO_STORE_BASE_URL, usually http://localhost: exempt from the https-only hop rule.
    allowHttp: true,
    maxBytes: MAX_JSON_BYTES,
  });
  let body: unknown;
  try {
    body = JSON.parse(res.body);
  } catch (cause) {
    throw new StoreFetchError("parse", "demo store returned non-JSON", { cause });
  }
  const product = readDemoProduct(body);
  return toSnapshot(product, parsed, new URL(`${base.origin}${base.path}/`), res.receivedAt);
}

function toSnapshot(p: DemoProduct, parsed: ParsedProductUrl, base: URL, fetchedAt: Date): ProductSnapshot {
  const variants: VariantSnapshot[] = p.sizes.map((s, i) => ({
    externalId: s.label,
    sizeLabel: s.label,
    colorLabel: null,
    optionValues: { Size: s.label },
    inStock: s.inStock,
    stockQty: s.qty,
    pricePaise: p.pricePaise,
    mrpPaise: p.mrpPaise,
    sortOrder: i,
  }));
  let imageUrl: string | null = null;
  try {
    imageUrl = p.imageUrl ? new URL(p.imageUrl, base).href : null;
  } catch {
    imageUrl = null;
  }
  return {
    externalId: parsed.externalId,
    canonicalUrl: parsed.canonicalUrl,
    title: p.title,
    brand: p.brand,
    imageUrl,
    colorLabel: p.colorLabel,
    currency: "INR",
    pricePaise: p.pricePaise,
    mrpPaise: p.mrpPaise,
    variants,
    fetchedAt,
  };
}

function readDemoProduct(body: unknown): DemoProduct {
  if (!isObject(body)) throw new StoreFetchError("parse", "demo product is not an object");
  const title = str(body.title);
  const pricePaise = num(body.pricePaise);
  if (!title || pricePaise === undefined) throw new StoreFetchError("parse", "demo product is missing title or price");
  const seen = new Set<string>();
  const sizes: DemoSize[] = [];
  for (const s of arr(body.sizes)) {
    const label = isObject(s) ? str(s.label) : undefined;
    if (!isObject(s) || !label || seen.has(label)) continue;
    seen.add(label);
    const inStock = s.inStock === true;
    sizes.push({ label, inStock, qty: Math.max(0, Math.trunc(num(s.qty) ?? (inStock ? 1 : 0))) });
  }
  if (!sizes.length) throw new StoreFetchError("parse", "demo product has no sizes");
  return {
    id: str(body.id) ?? "",
    title,
    brand: str(body.brand) ?? null,
    imageUrl: str(body.imageUrl) ?? "",
    colorLabel: str(body.colorLabel) ?? null,
    pricePaise: Math.round(pricePaise),
    mrpPaise: Math.round(num(body.mrpPaise) ?? pricePaise),
    sizes,
  };
}

interface DemoBase {
  url: URL;
  origin: string;
  /** Path prefix without trailing slash ("" when the app is served at the root). */
  path: string;
}

function demoBase(raw: string | undefined): DemoBase | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return { url, origin: url.origin, path: url.pathname.replace(/\/+$/, "") };
  } catch {
    return null;
  }
}

function baseFromCanonical(canonicalUrl: string): DemoBase | null {
  const i = canonicalUrl.indexOf(LISTING_PREFIX);
  return i > 0 ? demoBase(canonicalUrl.slice(0, i)) : null;
}
