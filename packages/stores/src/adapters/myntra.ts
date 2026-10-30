import { ACCEPT, MAX_JSON_BYTES, httpGet } from "../http";
import { arr, extractAssignedJson, isObject, num, obj, paiseFromRupees as paise, str, type JsonObject } from "../json";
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
 * Myntra. A listing is a style id (one colour); sizes are SKUs.
 *
 * Data sources (verified 2026-10-30):
 * - Product page https://www.myntra.com/<styleId> embeds `window.__myx = {"pdpData": {...}}` with
 *   sizes[].available and per-seller price/stock in sizes[].sizeSellerData. No auth needed. ~100 KB gzipped.
 *   Unknown ids still return 200, with `pdpData: null`.
 * - JSON gateway https://www.myntra.com/gateway/v2/product/<styleId> returns the same style object
 *   (minus `price`) in ~5 KB, but only with the anonymous `at` cookie the page sets (401 without).
 *   Unknown ids return 404.
 * We warm up via the page, keep the cookie, and use the gateway until it is rejected. That cuts
 * bandwidth ~20x, which matters once requests go through a metered residential proxy.
 */

export const MYNTRA_ORIGIN = "https://www.myntra.com";

export const myntra: StoreAdapter = {
  id: "myntra",
  parseUrl: parseMyntraUrl,
  async fetchProduct(parsed, ctx) {
    const { style, receivedAt } = await fetchStyle(parsed.externalId, ctx);
    return toSnapshot(style, parsed, receivedAt);
  },
};

export function parseMyntraUrl(url: URL): ParsedProductUrl | null {
  const host = normalizeHost(url.hostname);
  if (host !== "myntra.com" && host !== "m.myntra.com") return null;
  const segments = url.pathname.split("/").filter(Boolean).map(decodeSegment);
  if (segments.at(-1)?.toLowerCase() === "buy") segments.pop();
  const styleId = segments.at(-1);
  if (!styleId || !/^[1-9]\d{3,11}$/.test(styleId)) return null;
  return {
    adapter: "myntra",
    storeSlug: "myntra",
    domain: "myntra.com",
    externalId: styleId,
    canonicalUrl: `${MYNTRA_ORIGIN}/${styleId}`,
  };
}

/** Anonymous session cookie that unlocks the JSON gateway. Process-wide; refreshed by any page fetch. */
export const myntraSession = {
  token: null as string | null,
  clear() {
    this.token = null;
  },
};

interface FetchedStyle {
  style: JsonObject;
  receivedAt: Date;
}

export async function fetchStyle(styleId: string, ctx?: FetchContext, origin = MYNTRA_ORIGIN): Promise<FetchedStyle> {
  if (!/^\d+$/.test(styleId)) throw new StoreFetchError("not_found", `invalid Myntra style id "${styleId}"`);
  const token = myntraSession.token;
  if (token) {
    try {
      const viaGateway = await fetchFromGateway(styleId, token, ctx, origin);
      if (viaGateway) return viaGateway;
    } catch (err) {
      // A blocked or malformed gateway response says nothing about the product: retry via the page.
      if (!(err instanceof StoreFetchError) || (err.kind !== "blocked" && err.kind !== "parse")) throw err;
    }
    myntraSession.clear();
  }
  return fetchFromPage(styleId, ctx, origin);
}

async function fetchFromGateway(styleId: string, token: string, ctx: FetchContext | undefined, origin: string) {
  const res = await httpGet(`${origin}/gateway/v2/product/${styleId}`, ctx, {
    profile: "xhr",
    accept: ACCEPT.json,
    headers: { cookie: `at=${token}`, referer: `${origin}/${styleId}` },
    allowStatus: [401],
    maxBytes: MAX_JSON_BYTES,
  });
  if (res.status === 401) return null;
  const style = obj(parseJson(res.body, "Myntra gateway"), "style");
  if (!Object.keys(style).length) throw new StoreFetchError("parse", "Myntra gateway response has no style");
  return { style, receivedAt: res.receivedAt };
}

async function fetchFromPage(styleId: string, ctx: FetchContext | undefined, origin: string): Promise<FetchedStyle> {
  const res = await httpGet(`${origin}/${styleId}`, ctx, { profile: "navigate", accept: ACCEPT.html });
  const token = res.headers.getSetCookie?.().map((c) => /^at=([^;]+)/.exec(c)?.[1]).find(Boolean);
  if (token) myntraSession.token = token;
  return { style: extractPdpData(res.body, styleId), receivedAt: res.receivedAt };
}

/** The style object embedded in a product page. Throws not_found for `pdpData: null`. */
export function extractPdpData(html: string, styleId: string): JsonObject {
  const myx = extractAssignedJson(html, "window.__myx");
  if (!isObject(myx)) throw new StoreFetchError("parse", "Myntra page has no window.__myx data");
  if (!isObject(myx.pdpData)) {
    if ("pdpData" in myx) throw new StoreFetchError("not_found", `Myntra has no product ${styleId}`);
    throw new StoreFetchError("parse", "Myntra page data has no pdpData");
  }
  return myx.pdpData;
}

function parseJson(body: string, what: string): unknown {
  try {
    return JSON.parse(body);
  } catch (cause) {
    throw new StoreFetchError("parse", `${what} returned non-JSON`, { cause });
  }
}

interface SellerOffer {
  sellerId: number | undefined;
  available: number;
  pricePaise: number | undefined;
  mrpPaise: number | undefined;
}

/** Turn a Myntra style object (page `pdpData` or gateway `style`) into a snapshot. */
export function toSnapshot(style: JsonObject, parsed: ParsedProductUrl, fetchedAt: Date): ProductSnapshot {
  const id = str(style.id);
  if (id && id !== parsed.externalId) {
    // Myntra served a different style (merged/relisted); this listing no longer exists as such.
    throw new StoreFetchError("not_found", `Myntra returned style ${id} for ${parsed.externalId}`);
  }
  const title = str(style.name);
  if (!title) throw new StoreFetchError("parse", "Myntra style has no name");

  const listingMrp = paise(obj(style, "price").mrp ?? style.mrp);
  // (sku, seller) pairs in the order Myntra's buy button prefers them; several sellers per sku.
  const sellerPreference = new Map<string, number[]>();
  for (const o of arr(style.buyButtonSellerOrder).filter(isObject)) {
    const sku = str(o.skuId);
    const seller = num(o.sellerPartnerId);
    if (sku && seller !== undefined) sellerPreference.set(sku, [...(sellerPreference.get(sku) ?? []), seller]);
  }

  const variants: VariantSnapshot[] = [];
  for (const [index, size] of arr(style.sizes).filter(isObject).entries()) {
    const skuId = str(size.skuId);
    const label = str(size.label);
    if (!skuId || !label) continue;

    const offers: SellerOffer[] = arr(size.sizeSellerData)
      .filter(isObject)
      .map((s) => ({
        sellerId: num(s.sellerPartnerId),
        available: num(s.availableCount) ?? 0,
        pricePaise: paise(s.discountedPrice),
        mrpPaise: paise(s.mrp),
      }));
    const live = offers.filter((o) => o.available > 0);
    // The offer Myntra's buy button would use, else the cheapest one in stock.
    const preferred = (sellerPreference.get(skuId) ?? [])
      .map((id) => live.find((o) => o.sellerId === id))
      .find(Boolean);
    const offer = preferred ?? [...live].sort((a, b) => (a.pricePaise ?? Infinity) - (b.pricePaise ?? Infinity))[0];
    const inStock = size.available === true;
    const { sizeLabel, scales } = sizeLabelFor(label, size);

    variants.push({
      externalId: skuId,
      sizeLabel,
      colorLabel: null,
      optionValues: { Size: sizeLabel, ...scales },
      inStock,
      stockQty: live.length ? live.reduce((sum, o) => sum + o.available, 0) : inStock ? null : 0,
      pricePaise: offer?.pricePaise ?? null,
      mrpPaise: offer?.mrpPaise ?? listingMrp ?? null,
      sortOrder: index,
    });
  }
  if (!variants.length) throw new StoreFetchError("parse", `Myntra style ${parsed.externalId} has no sizes`);

  // Derived from live offers first so the page and the gateway (which lacks `price`) agree.
  // `price.discounted` only matters when nothing is in stock.
  const offerPrices = variants.filter((v) => v.inStock && v.pricePaise != null).map((v) => v.pricePaise!);
  const listingPrice = offerPrices.length ? Math.min(...offerPrices) : (paise(obj(style, "price").discounted) ?? null);
  // Sold-out sizes carry no offer; they show the listing price, as Myntra's size picker does.
  for (const v of variants) v.pricePaise ??= listingPrice;

  return {
    externalId: parsed.externalId,
    canonicalUrl: parsed.canonicalUrl,
    title,
    brand: str(obj(style, "brand").name) ?? str(style.brand) ?? null,
    imageUrl: imageFor(style),
    colorLabel: str(style.baseColour) ?? null,
    currency: "INR",
    pricePaise: listingPrice,
    mrpPaise: listingMrp ?? null,
    variants,
    fetchedAt,
  };
}

/**
 * Footwear sizes carry a scale ("UK" 8, "US" 9, "EURO" 42); the first entry is the one Myntra
 * labels the size with. Apparel has no prefix ("M").
 */
function sizeLabelFor(label: string, size: JsonObject): { sizeLabel: string; scales: Record<string, string> } {
  const scales: Record<string, string> = {};
  let primary: string | undefined;
  for (const entry of arr(size.allSizesList).filter(isObject)) {
    const prefix = str(entry.prefix);
    const value = str(entry.sizeValue);
    if (!prefix || !value) continue;
    scales[prefix] = value;
    if (!primary && value === label) primary = prefix;
  }
  const sizeLabel = primary && /^\d/.test(label) ? `${primary} ${label}` : label;
  return { sizeLabel, scales };
}

function imageFor(style: JsonObject): string | null {
  const albums = arr(obj(style, "media").albums).filter(isObject);
  const album = albums.find((a) => a.name === "default") ?? albums[0];
  const image = arr(album?.images).find(isObject);
  if (!image) return null;
  const templated = str(image.secureSrc);
  if (templated) {
    return templated.replace("($height)", "720").replace("($qualityPercentage)", "90").replace("($width)", "540");
  }
  return str(image.imageURL)?.replace(/^http:/, "https:") ?? null;
}
