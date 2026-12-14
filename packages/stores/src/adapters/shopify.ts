import { knownStoreForHost, shopifySlug } from "../catalog";
import { ACCEPT, MAX_JSON_BYTES, httpGet, type HttpGetOptions } from "../http";
import { arr, isObject, num, str, type JsonObject } from "../json";
import { assertPublicHost, decodeSegment, isHostOf, isPublicHostname, normalizeHost } from "../url";
import { cleanShopifyTitle } from "./shopify-title";
import {
  StoreFetchError,
  type FetchContext,
  type ParsedProductUrl,
  type ProductSnapshot,
  type StoreAdapter,
  type VariantSnapshot,
} from "../types";

/**
 * Any Shopify store. A listing is a product handle; variants are Shopify variants.
 *
 * Data source: https://<shop>/products/<handle>.js (the theme AJAX API every Shopify storefront
 * serves): variants with `available`, integer prices in minor units (paise for INR shops) and
 * option values. Verified 2026-10-30 against the stores in the catalog.
 */

// Locale prefix (/en-in), optional collection, then /products/<handle>, optionally with an API suffix.
const PRODUCT_PATH =
  /^(?:\/[a-z]{2}(?:-[a-z0-9]{2,4})?)?(?:\/collections\/[^/]+)?\/products\/([^/]+?)(?:\.(?:js|json|oembed|xml))?\/?$/i;

export const shopify: StoreAdapter = {
  id: "shopify",
  parseUrl: parseShopifyUrl,
  fetchProduct: fetchShopifyProduct,
};

export function parseShopifyUrl(url: URL): ParsedProductUrl | null {
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const known = knownStoreForHost(url.hostname);
  if (known && known.adapter !== "shopify") return null;
  if (!known && !isPublicHostname(url.hostname)) return null;

  const match = PRODUCT_PATH.exec(url.pathname);
  const handle = match?.[1] ? decodeSegment(match[1]).toLowerCase().trim() : "";
  if (!handle || /[\s/?#]/.test(handle)) return null;

  const domain = normalizeHost(url.hostname);
  const webHost = known?.webHost ?? url.hostname.toLowerCase().replace(/\.$/, "");
  return {
    adapter: "shopify",
    storeSlug: known?.slug ?? shopifySlug(domain),
    domain,
    externalId: handle,
    canonicalUrl: productUrl(webHost, handle),
  };
}

const productUrl = (host: string, handle: string) => `https://${host}/products/${encodeURIComponent(handle)}`;

export async function fetchShopifyProduct(parsed: ParsedProductUrl, ctx?: FetchContext): Promise<ProductSnapshot> {
  const host = fetchHost(parsed);
  const known = knownStoreForHost(host);
  if (!known) await assertPublicHost(host);
  const opts = requestOptions(parsed.domain, Boolean(known));

  const res = await httpGet(`${productUrl(host, parsed.externalId)}.js`, ctx, opts);
  const finalUrl = new URL(res.url);
  if (/\/password\/?$/.test(finalUrl.pathname)) {
    throw new StoreFetchError("blocked", `${parsed.domain} is password-protected right now`);
  }
  let product: unknown;
  try {
    product = JSON.parse(res.body);
  } catch {
    product = undefined;
  }
  if (!isObject(product) || !Array.isArray(product.variants)) {
    // A catalog store is a Shopify store having a bad moment (maintenance page, theme glitch): retry.
    if (known) throw new StoreFetchError("parse", `${parsed.domain} returned no product JSON for /products/${parsed.externalId}.js`);
    throw new StoreFetchError("unsupported", `${parsed.domain} is not a Shopify store (no product JSON at /products/${parsed.externalId}.js)`);
  }
  if (!known) await assertInrStore(host, ctx, opts);

  // Follow the shop's own www/apex redirect so the link we send users to doesn't bounce.
  const canonicalHost = isHostOf(finalUrl.hostname, parsed.domain) ? finalUrl.hostname : host;
  return toSnapshot(product, { ...parsed, canonicalUrl: productUrl(canonicalHost, parsed.externalId) }, res.receivedAt);
}

/** JSON requests that stay on the shop's domain; hops on user-supplied domains are DNS-checked too. */
function requestOptions(domain: string, known: boolean): HttpGetOptions {
  return {
    profile: "xhr",
    accept: ACCEPT.json,
    allowedDomain: domain,
    maxBytes: MAX_JSON_BYTES,
    ...(known ? {} : { checkRedirectHost: assertPublicHost, publicOnly: true }),
  };
}

/** Host to request: the stored canonical URL's host when it belongs to the store's domain. */
function fetchHost(parsed: ParsedProductUrl): string {
  try {
    const host = new URL(parsed.canonicalUrl).hostname;
    if (isHostOf(host, parsed.domain)) return host;
  } catch {
    // fall through
  }
  return knownStoreForHost(parsed.domain)?.webHost ?? parsed.domain;
}

// Shop currency from /meta.json, cached per host: prices are only paise if the shop sells in INR.
const currencyCache = new Map<string, { currency: string | null; expiresAt: number }>();
const CURRENCY_TTL_MS = 24 * 3600 * 1000;

async function assertInrStore(host: string, ctx: FetchContext | undefined, opts: HttpGetOptions): Promise<void> {
  let cached = currencyCache.get(host);
  if (!cached || cached.expiresAt < Date.now()) {
    let currency: string | null = null;
    try {
      const res = await httpGet(`https://${host}/meta.json`, ctx, opts);
      currency = str((JSON.parse(res.body) as JsonObject).currency)?.toUpperCase() ?? null;
    } catch {
      // meta.json is optional; without it we assume an Indian shop rather than fail the listing.
    }
    cached = { currency, expiresAt: Date.now() + CURRENCY_TTL_MS };
    currencyCache.set(host, cached);
  }
  if (cached.currency && cached.currency !== "INR") {
    throw new StoreFetchError("unsupported", `${host} sells in ${cached.currency}; only INR stores are supported`);
  }
}

interface ShopifyOption {
  name: string;
  values: string[];
}

export function toSnapshot(product: JsonObject, parsed: ParsedProductUrl, fetchedAt: Date): ProductSnapshot {
  const rawTitle = str(product.title);
  if (!rawTitle) throw new StoreFetchError("parse", "Shopify product has no title");
  const vendor = str(product.vendor);

  const options = readOptions(product);
  const sizeIdx = pickSizeOption(options);
  const colorIdx = options.findIndex((o, i) => i !== sizeIdx && /colou?r|shade/i.test(o.name));
  // Only a listing without a colour option may take its colour from the title.
  const { title, colorway } = cleanShopifyTitle(rawTitle, vendor, { extractColorway: colorIdx < 0 });
  const otherIdx = options.map((_, i) => i).filter((i) => i !== sizeIdx && i !== colorIdx);

  const rows: (VariantSnapshot & { rank: [number, number, number] })[] = [];
  for (const [index, variant] of arr(product.variants).filter(isObject).entries()) {
    const id = str(variant.id);
    if (!id) continue;
    const values = variantOptionValues(variant, options.length);
    const optionValues: Record<string, string> = {};
    options.forEach((o, i) => {
      const v = values[i];
      if (v && !isDefaultTitle(o, v)) optionValues[o.name] = v;
    });

    const size = sizeIdx >= 0 ? values[sizeIdx] : undefined;
    const color = colorIdx >= 0 ? values[colorIdx] : undefined;
    const rest = otherIdx.map((i) => values[i]).filter((v): v is string => Boolean(v) && v !== "Default Title");
    const sizeLabel =
      size && sizeIdx >= 0 ? withScale(options[sizeIdx]!.name, size) : rest.length ? rest.join(" / ") : "One Size";

    const price = minorUnits(variant.price);
    const compareAt = minorUnits(variant.compare_at_price);
    rows.push({
      externalId: id,
      sizeLabel,
      colorLabel: color ?? null,
      optionValues,
      inStock: variant.available === true,
      stockQty: null,
      pricePaise: price ?? null,
      mrpPaise: compareAt && price !== undefined && compareAt > price ? compareAt : (price ?? null),
      sortOrder: 0,
      // Colour-major, then size in the store's own option order, so each colour's sizes run smallest first.
      rank: [
        color && colorIdx >= 0 ? options[colorIdx]!.values.indexOf(color) : 0,
        size && sizeIdx >= 0 ? options[sizeIdx]!.values.indexOf(size) : 0,
        index,
      ],
    });
  }
  if (!rows.length) throw new StoreFetchError("parse", `Shopify product ${parsed.externalId} has no variants`);

  rows.sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2]);
  const variants: VariantSnapshot[] = rows.map(({ rank: _rank, ...v }, i) => ({ ...v, sortOrder: i }));

  const colors = colorIdx >= 0 ? options[colorIdx]!.values : [];
  const priced = variants.filter((v) => v.pricePaise != null);
  const pool = priced.some((v) => v.inStock) ? priced.filter((v) => v.inStock) : priced;
  const cheapest = pool.reduce<VariantSnapshot | undefined>((min, v) => (!min || v.pricePaise! < min.pricePaise! ? v : min), undefined);

  return {
    externalId: parsed.externalId,
    canonicalUrl: parsed.canonicalUrl,
    title,
    brand: vendor ?? null,
    imageUrl: absoluteUrl(str(product.featured_image) ?? str(arr(product.images)[0])),
    colorLabel: colors.length === 1 ? colors[0]! : colorIdx < 0 ? colorway : null,
    currency: "INR",
    pricePaise: cheapest?.pricePaise ?? null,
    mrpPaise: cheapest?.mrpPaise ?? null,
    variants,
    fetchedAt,
  };
}

/** `options` is [{ name, values }] in the .js API; older themes/endpoints give plain names. */
function readOptions(product: JsonObject): ShopifyOption[] {
  const variants = arr(product.variants).filter(isObject);
  return arr(product.options).map((o, i) => {
    const name = (isObject(o) ? str(o.name) : str(o)) ?? `Option ${i + 1}`;
    const listed = isObject(o) ? arr(o.values).map(str).filter((v): v is string => Boolean(v)) : [];
    const values = listed.length
      ? listed
      : [...new Set(variants.map((v) => variantOptionValues(v, i + 1)[i]).filter((v): v is string => Boolean(v)))];
    return { name, values };
  });
}

function variantOptionValues(variant: JsonObject, count: number): (string | undefined)[] {
  const list = arr(variant.options).map(str);
  return Array.from({ length: count }, (_, i) => list[i] ?? str(variant[`option${i + 1}`]));
}

const isDefaultTitle = (o: ShopifyOption, v: string) => o.name === "Title" && v === "Default Title";

const SIZE_VALUE =
  /^(?:(?:uk|us|eu|euro|ind?)\s?)?\d{1,2}(?:\.5)?(?:\s?(?:uk|us|eu))?$|^(?:x{0,3}s|m|x{0,4}l|\dxl|xxs|os|o\/s|one ?size|free ?size)$|^\d{2}\s?[x×]\s?\d{2}$|^\d{1,2}\s?-\s?\d{1,2}\s?(?:m|y|yrs?|years?)$|^[smlx]{1,4}\/[smlx]{1,4}$/i;

/** Index of the size option: by name ("Size", "UK Size", "Shoe Size (UK)"...), else by its values. */
export function pickSizeOption(options: ShopifyOption[]): number {
  const byName = options.findIndex((o) => /size/i.test(o.name));
  if (byName >= 0) return byName;
  return options.findIndex((o) => {
    if (/colou?r|shade/i.test(o.name) || !o.values.length) return false;
    const sizeLike = o.values.filter((v) => SIZE_VALUE.test(v.trim())).length;
    return sizeLike / o.values.length >= 0.8;
  });
}

/** "Shoe Size (UK)" + "8" -> "UK 8", so alerts read like the store's size chart. */
export function withScale(optionName: string, value: string): string {
  const v = value.trim();
  if (!/^\d{1,2}(?:\.\d)?$/.test(v)) return v;
  const scale = /\b(UK|US|EU|EUR|EURO|IND)\b/i.exec(optionName)?.[1];
  return scale ? `${scale.toUpperCase()} ${v}` : v;
}

/** Shopify's .js API uses integer minor units; tolerate "1599.00"-style strings from odd themes. */
function minorUnits(v: unknown): number | undefined {
  if (typeof v === "string" && v.includes(".")) {
    const n = num(v);
    return n === undefined ? undefined : Math.round(n * 100);
  }
  const n = num(v);
  return n === undefined || n < 0 ? undefined : Math.round(n);
}

function absoluteUrl(src: string | undefined): string | null {
  if (!src) return null;
  if (src.startsWith("//")) return `https:${src}`;
  return /^https?:\/\//.test(src) ? src : null;
}
