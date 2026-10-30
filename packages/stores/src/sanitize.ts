import { isHostOf } from "./url";
import { StoreFetchError, type ParsedProductUrl, type ProductSnapshot, type VariantSnapshot } from "./types";

/** Sanity bounds on what any adapter may hand to the database and to alert copy. */
export const SNAPSHOT_LIMITS = {
  variants: 300,
  title: 200,
  brand: 80,
  /** Size and colour labels. */
  label: 40,
  optionName: 40,
  optionValue: 60,
  options: 10,
  externalId: 200,
  url: 2048,
} as const;

const L = SNAPSHOT_LIMITS;

/**
 * Adapter output is upstream data: bound it before it reaches the DB, the UI and paid message
 * templates. Throws StoreFetchError("parse") for snapshots that can't be right (no title, too many
 * variants, a canonical URL off the store's domain); otherwise trims, clamps and drops bad values.
 */
export function sanitizeSnapshot(snap: ProductSnapshot, parsed: ParsedProductUrl): ProductSnapshot {
  const where = `${parsed.storeSlug}/${parsed.externalId}`;
  const fail = (why: string) => new StoreFetchError("parse", `${where}: ${why}`);

  if (!Array.isArray(snap.variants)) throw fail("snapshot has no variants");
  if (snap.variants.length > L.variants) throw fail(`${snap.variants.length} variants (more than ${L.variants})`);
  const externalId = typeof snap.externalId === "string" ? snap.externalId.trim() : "";
  if (!externalId || externalId.length > L.externalId) throw fail("snapshot has no usable listing id");
  assertOnStore(snap.canonicalUrl, parsed, fail);

  const title = clean(snap.title, L.title);
  if (!title) throw fail("snapshot has no title");

  const variants = snap.variants.map((v): VariantSnapshot => {
    const sizeLabel = clean(v.sizeLabel, L.label);
    if (!sizeLabel) throw fail("a size has no label");
    return { ...v, sizeLabel, colorLabel: clean(v.colorLabel, L.label) ?? null, optionValues: cleanOptions(v.optionValues) };
  });

  return {
    ...snap,
    externalId,
    title,
    brand: clean(snap.brand, L.brand) ?? null,
    imageUrl: webUrl(snap.imageUrl),
    colorLabel: clean(snap.colorLabel, L.label) ?? null,
    variants,
  };
}

/** The canonical URL is what users are sent to: it must be on the listing's store (or a subdomain). */
function assertOnStore(raw: string, parsed: ParsedProductUrl, fail: (why: string) => StoreFetchError): void {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw fail("canonical URL is not a URL");
  }
  // The demo store is our own server, usually plain http on localhost; its domain includes the port.
  const httpOk = parsed.adapter === "demo" && url.protocol === "http:";
  if (url.protocol !== "https:" && !httpOk) throw fail(`canonical URL is not https (${url.protocol})`);
  if (url.username || url.password) throw fail("canonical URL carries credentials");
  const domain = parsed.domain.replace(/:\d+$/, "");
  if (!isHostOf(url.hostname, domain)) throw fail(`canonical URL host ${url.hostname} is not on ${domain}`);
}

/** Collapse whitespace and control characters (Postgres rejects NUL), trim, and clamp to `max` characters. */
export function clean(value: string | null | undefined, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const s = value.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
  if (!s) return undefined;
  const chars = Array.from(s); // code points, so an emoji is never cut in half
  return chars.length <= max ? s : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

function cleanOptions(values: Record<string, string> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!values || typeof values !== "object") return out;
  for (const [k, v] of Object.entries(values)) {
    if (Object.keys(out).length >= L.options) break;
    const key = clean(k, L.optionName);
    const value = clean(typeof v === "string" ? v : undefined, L.optionValue);
    if (key && value) out[key] = value;
  }
  return out;
}

/** Image URLs are rendered by browsers, mail clients and Telegram: http(s) only (no data:, javascript:, …). */
function webUrl(raw: string | null | undefined): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s || s.length > L.url) return null;
  try {
    const { protocol } = new URL(s);
    return protocol === "https:" || protocol === "http:" ? s : null;
  } catch {
    return null;
  }
}
