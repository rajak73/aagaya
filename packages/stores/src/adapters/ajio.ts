import { httpGet } from "../http";
import { arr, extractAssignedJson, isObject, num, obj, paiseFromRupees as paise, str, type JsonObject } from "../json";
import { decodeSegment, isHostOf, normalizeHost } from "../url";
import {
  StoreFetchError,
  type FetchContext,
  type ParsedProductUrl,
  type ProductSnapshot,
  type StoreAdapter,
  type VariantSnapshot,
} from "../types";

/**
 * AJIO. A listing is a product code like "469581234_black" (one colour); sizes are variant
 * codes like "469581234003". Codes are lower-cased. A size-level link (/p/469581234003) shows the
 * colour's page, so its snapshot carries the colour-level code and URL: every link to one listing
 * converges on one externalId (see ProductSnapshot.externalId).
 *
 * Data source (verified 2026-10-30): the product page embeds `window.__PRELOADED_STATE__` with
 * product.productDetails.variantOptions[] carrying per-size stock status/level and price.
 * The JSON API (/api/p/<code>) and category/sitemap pages are refused by Akamai ("Access Denied")
 * for server-side clients, and product pages are only intermittently allowed: production needs a
 * residential proxy (FETCH_PROXY_URL) and should expect `blocked` failures.
 */

const WEB_HOST = "www.ajio.com";

export const ajio: StoreAdapter = {
  id: "ajio",
  parseUrl: parseAjioUrl,
  async fetchProduct(parsed, ctx) {
    const res = await httpGet(pageUrl(parsed), ctx, {
      profile: "navigate",
      // An explicit empty Accept, as in the request shape that got through Akamai during testing.
      accept: "",
      allowedDomain: "ajio.com",
    });
    return toSnapshot(extractProductDetails(res.body), parsed, res.receivedAt);
  },
};

export function parseAjioUrl(url: URL): ParsedProductUrl | null {
  if (!isHostOf(url.hostname, "ajio.com")) return null;
  const segments = url.pathname.split("/").filter(Boolean).map(decodeSegment);
  const p = segments.lastIndexOf("p");
  const code = p >= 0 ? segments[p + 1]?.toLowerCase() : undefined;
  if (!code || !/^\d{6,15}(?:_[a-z0-9-]+)?$/.test(code)) return null;
  // Brand sub-stores (luxe.ajio.com, ...) serve their own product pages; www and m. are the main store.
  const host = normalizeHost(url.hostname);
  const webHost = host === "ajio.com" || host === "m.ajio.com" ? WEB_HOST : host;
  return {
    adapter: "ajio",
    storeSlug: "ajio",
    domain: "ajio.com",
    externalId: code,
    canonicalUrl: `https://${webHost}/p/${code}`,
  };
}

/** Page to fetch for a stored listing: the canonical URL if it is an AJIO host, else the main store. */
function pageUrl(parsed: ParsedProductUrl, code = parsed.externalId): string {
  let host = WEB_HOST;
  try {
    const canonicalHost = new URL(parsed.canonicalUrl).hostname;
    if (isHostOf(canonicalHost, "ajio.com")) host = canonicalHost;
  } catch {
    // keep the main store
  }
  return `https://${host}/p/${encodeURIComponent(code)}`;
}

/**
 * The listing a page belongs to. A size-level code ("700189364003") or a bare base code
 * ("700189364") opens its colour's page, whose productDetails.code is the colour-level code
 * ("700189364_black"); anything else keeps the requested code.
 */
export function listingCode(details: JsonObject, requested: string): string {
  const pageCode = str(details.code)?.toLowerCase();
  if (!pageCode || pageCode === requested || !/^\d+$/.test(requested) || !/^\d{6,15}_[a-z0-9-]+$/.test(pageCode)) {
    return requested;
  }
  const base = str(details.baseProduct);
  const isSize = arr(details.variantOptions).some((o) => isObject(o) && str(o.code)?.toLowerCase() === requested);
  return isSize || (base !== undefined && requested.startsWith(base)) ? pageCode : requested;
}

export function extractProductDetails(html: string): JsonObject {
  const state = extractAssignedJson(html, "window.__PRELOADED_STATE__");
  if (!isObject(state)) throw new StoreFetchError("parse", "AJIO page has no __PRELOADED_STATE__");
  const status = num(obj(state, "httpError").status) ?? num(obj(state, "httpError").statusCode);
  if (status === 404 || status === 410) throw new StoreFetchError("not_found", "AJIO reports the product as missing");
  const details = obj(obj(state, "product"), "productDetails");
  if (!str(details.code)) throw new StoreFetchError("parse", "AJIO page state has no productDetails");
  return details;
}

const OUT_OF_STOCK = new Set(["outofstock", "notavailable", "soldout"]);

export function toSnapshot(details: JsonObject, parsed: ParsedProductUrl, fetchedAt: Date): ProductSnapshot {
  const title = str(details.name);
  if (!title) throw new StoreFetchError("parse", "AJIO product has no name");
  const listingPrice = paise(obj(details, "price").value);
  const listingMrp = paise(obj(details, "wasPriceData").value) ?? listingPrice;
  const colorLabel = str(details.verticalColor) ?? str(obj(details, "fnlColorVariantData").color) ?? null;

  const options = arr(details.variantOptions).filter(isObject);
  // `priority` is AJIO's own size ordering; fall back to page order when it's missing.
  const ordered = options.every((o) => num(o.priority) !== undefined)
    ? [...options].sort((a, b) => num(a.priority)! - num(b.priority)!)
    : options;

  const variants: VariantSnapshot[] = [];
  for (const option of ordered) {
    const code = str(option.code);
    if (!code) continue;
    const qualifiers = Object.fromEntries(
      arr(option.variantOptionQualifiers)
        .filter(isObject)
        .map((q) => [str(q.qualifier) ?? "", str(q.value)] as const)
        .filter((e): e is readonly [string, string] => Boolean(e[0] && e[1])),
    );
    const sizeLabel = str(option.scDisplaySize) ?? qualifiers.standardSize ?? qualifiers.size ?? code;
    const stock = obj(option, "stock");
    const status = str(stock.stockLevelStatus)?.toLowerCase();
    const level = num(stock.stockLevel);
    const inStock = status ? !OUT_OF_STOCK.has(status) && (level === undefined || level > 0) : (level ?? 0) > 0;
    // Sold-out sizes keep a stale, undiscounted priceData (seen live: ₹2,499 vs ₹1,299 for the
    // in-stock sizes); show the listing price for them instead.
    const price = (inStock ? paise(obj(option, "priceData").value) : undefined) ?? listingPrice;

    const optionValues: Record<string, string> = { Size: sizeLabel };
    if (qualifiers.size && qualifiers.size !== sizeLabel) optionValues["Brand Size"] = qualifiers.size;
    if (colorLabel) optionValues.Color = colorLabel;

    variants.push({
      externalId: code,
      sizeLabel,
      colorLabel: null,
      optionValues,
      inStock,
      stockQty: inStock ? (level ?? null) : 0,
      pricePaise: price ?? null,
      mrpPaise: listingMrp !== undefined && price !== undefined ? Math.max(listingMrp, price) : (listingMrp ?? null),
      sortOrder: variants.length,
    });
  }
  if (!variants.length) throw new StoreFetchError("parse", `AJIO product ${parsed.externalId} has no sizes`);

  const code = listingCode(details, parsed.externalId);
  return {
    externalId: code,
    canonicalUrl: code === parsed.externalId ? parsed.canonicalUrl : pageUrl(parsed, code),
    title,
    brand: str(details.brandName) ?? str(obj(details, "fnlColorVariantData").brandName) ?? null,
    imageUrl: imageFor(details),
    colorLabel,
    currency: "INR",
    pricePaise: listingPrice ?? null,
    mrpPaise: listingMrp ?? null,
    variants,
    fetchedAt,
  };
}

function imageFor(details: JsonObject): string | null {
  const images = arr(details.images).filter(isObject);
  const pick =
    images.find((i) => i.format === "product" && i.imageType === "PRIMARY") ??
    images.find((i) => i.format === "product") ??
    images[0];
  return str(pick?.url) ?? null;
}
