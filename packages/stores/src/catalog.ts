import type { KnownStore } from "./types";
import { normalizeHost } from "./url";

interface CatalogEntry extends KnownStore {
  /** Host the store actually serves pages from (after its own www/apex redirect). */
  webHost: string;
}

/**
 * Shopify store slugs are always derived from the domain, for known and unknown shops alike, so a
 * shop that users added before it was listed here keeps its `stores` row when it gets listed.
 */
export const shopifySlug = (domain: string) => normalizeHost(domain).replace(/\./g, "-");

const shopify = (name: string, domain: string, webHost: string, accentColor = "#111111"): CatalogEntry => ({
  slug: shopifySlug(domain),
  name,
  adapter: "shopify",
  domain,
  webHost,
  accentColor,
});

// Shopify entries were verified live on 2026-10-30 (/products/<handle>.js returns product JSON,
// prices in paise). Checked and NOT Shopify: vegnonveg.com (custom stack), mainstreet.co.in
// (moved to a marketplace), thesouledstore.com (custom SPA).
const CATALOG: CatalogEntry[] = [
  { slug: "myntra", name: "Myntra", adapter: "myntra", domain: "myntra.com", webHost: "www.myntra.com", accentColor: "#ff3f6c" },
  { slug: "ajio", name: "AJIO", adapter: "ajio", domain: "ajio.com", webHost: "www.ajio.com", accentColor: "#2c4152" },
  shopify("Superkicks", "superkicks.in", "www.superkicks.in"),
  shopify("Crep Dog Crew", "crepdogcrew.com", "crepdogcrew.com"),
  shopify("Limited Edt", "limitededt.in", "limitededt.in"),
  shopify("Snitch", "snitch.co.in", "www.snitch.co.in"),
  shopify("Bonkers Corner", "bonkerscorner.com", "www.bonkerscorner.com"),
  shopify("Comet", "wearcomet.com", "www.wearcomet.com"),
  shopify("Urban Monkey", "urbanmonkey.com", "www.urbanmonkey.com"),
  shopify("Nobero", "nobero.com", "nobero.com"),
];

/** Stores seeded into the DB and shown on the landing page (the demo store is added by the seed). */
export const KNOWN_STORES: KnownStore[] = CATALOG.map(({ webHost: _webHost, ...store }) => store);

const byDomain = new Map(CATALOG.map((s) => [s.domain, s]));

/** Catalog entry for a hostname (www. ignored), if we list that store. */
export function knownStoreForHost(hostname: string): CatalogEntry | undefined {
  return byDomain.get(normalizeHost(hostname));
}
