import { WAITLIST_STORE_OPTIONS } from "@aagaya/shared";

/** Path words that never name a product. */
const NOISE = new Set(["buy", "p", "dp", "product", "products", "t", "in", "en", "shop", "item", "itm", "gp", "collections", "c", "pd", "s"]);

/** "6Q1tFM", "553558", "B0C1234XYZ": store ids, not words ("1", "270", "v2" stay). */
const looksLikeId = (w: string) => /^\d{4,}$/.test(w) || (w.length >= 5 && /\d/.test(w) && /[a-z]/i.test(w));

const SMALL = new Set(["and", "or", "of", "for", "with", "the", "a", "in", "on", "to"]);

function titleCase(words: string[]) {
  return words
    .map((w, i) => {
      const lower = w.toLowerCase();
      if (i > 0 && SMALL.has(lower)) return lower;
      if (/^(uk|us|eu|xl|xxl|xs|sb)$/i.test(w)) return w.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

/**
 * A readable product name from a store URL slug, or null.
 * myntra.com/sports-shoes/nike/nike-men-air-jordan-1-low-sneakers/26371556/buy -> "Nike Men Air Jordan 1 Low Sneakers"
 * nike.com/in/t/air-jordan-1-low-shoes-6Q1tFM/553558-140 -> "Air Jordan 1 Low Shoes"
 */
export function productNameFromUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return null;
  }
  const segments = url.pathname
    .split("/")
    .map((s) => {
      try {
        return decodeURIComponent(s).trim();
      } catch {
        return s.trim();
      }
    })
    // Drop noise words and locale segments ("en_in", "en-gb").
    .filter((s) => s && !NOISE.has(s.toLowerCase()) && !/^[a-z]{2}[-_][a-z]{2}$/i.test(s));
  // The most descriptive segment: the one with the most words.
  let best: string[] = [];
  for (const seg of segments) {
    const words = seg
      .replace(/\.(html?|php|aspx?)$/i, "")
      .split(/[-_+\s]+/)
      .filter((w) => w && !looksLikeId(w));
    if (words.length > best.length) best = words;
  }
  if (best.length < 2) return null;
  const name = titleCase(best);
  return name.length > 60 ? `${name.slice(0, 57).trimEnd()}…` : name;
}

/** "www.myntra.com" -> "myntra.com"; null for junk. */
export function displayHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
    return u.hostname.replace(/^(www|m)\./, "");
  } catch {
    return null;
  }
}

/** Friendly store name for a host we know from the survey list ("amazon.in" -> "Amazon Fashion"). */
export function storeLabelForHost(host: string | null): string | null {
  if (!host) return null;
  const h = host.toLowerCase();
  const hit = WAITLIST_STORE_OPTIONS.find((o) => o.id !== "other" && h.includes(o.id === "hm" ? "hm.com" : o.id));
  if (hit) return hit.id === "amazon" ? "Amazon" : hit.label;
  return null;
}

/** True when `host` belongs to one of `domains` (subdomains included). */
export function hostMatches(host: string | null, domains: string[]): boolean {
  if (!host) return false;
  const h = host.toLowerCase();
  return domains.some((d) => {
    const dd = d.toLowerCase().replace(/^www\./, "");
    return h === dd || h.endsWith(`.${dd}`);
  });
}
