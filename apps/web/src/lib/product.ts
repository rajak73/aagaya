import { formatPaise } from "@aagaya/shared";
import type { StockEventDTO, VariantDTO } from "./contracts";

/** "30" -> "size 30", "UK 9" -> "UK 9", "M" -> "size M", "Free Size" -> "Free Size": reads naturally in copy. */
export function sizePhrase(label: string): string {
  const l = label.trim();
  if (/size/i.test(l) || /^(uk|us|eu|ind?|euro)\b/i.test(l)) return l;
  return `size ${l}`;
}

/** sizePhrase() at the start of a sentence: "Size 30", "UK 9". */
export function sizePhraseStart(label: string): string {
  const p = sizePhrase(label);
  return p.charAt(0).toUpperCase() + p.slice(1);
}

/** A size counts as sold out if it's out of stock or vanished from the listing. */
export const isSoldOut = (v: Pick<VariantDTO, "inStock" | "isActive">) => !v.inStock || !v.isActive;

/** "M", or "M · Almond Buff" when the size's colour isn't the listing's own (a multi-colour listing). */
export const variantLabel = (v: Pick<VariantDTO, "sizeLabel" | "colorLabel">, listingColor: string | null) =>
  v.colorLabel && v.colorLabel !== listingColor ? `${v.sizeLabel} · ${v.colorLabel}` : v.sizeLabel;

/** Sizes per colour, in store order; one group with no colour when the sizes don't differ by colour. */
export function colorGroups<V extends Pick<VariantDTO, "colorLabel">>(variants: V[]): { color: string | null; variants: V[] }[] {
  const groups = new Map<string | null, V[]>();
  for (const v of variants) groups.set(v.colorLabel, [...(groups.get(v.colorLabel) ?? []), v]);
  return groups.size > 1 ? [...groups].map(([color, vs]) => ({ color, variants: vs })) : [{ color: null, variants }];
}

/** History dot tone: mint = stock came back / appeared, muted = gone, ink = price change. (Volt isn't a status colour.) */
export type EventTone = "ink" | "mint" | "muted";

/** Events from one check: same moment, same kind of change, same prices — shown as one line. */
export interface EventGroup {
  key: string;
  type: StockEventDTO["type"];
  createdAt: string;
  oldPricePaise: number | null;
  newPricePaise: number | null;
  /** Size labels in store order (empty for listing-level changes). */
  sizes: string[];
  events: StockEventDTO[];
}

/**
 * Group history (newest first) so a price change across five sizes reads as one line. Groups keep
 * the order of their first event; sizes follow `variantOrder` (store order) when given.
 */
export function groupEvents(history: StockEventDTO[], variantOrder?: ReadonlyMap<number, number>): EventGroup[] {
  const groups = new Map<string, EventGroup>();
  for (const e of history) {
    const key = [e.createdAt, e.type, e.oldPricePaise ?? "", e.newPricePaise ?? ""].join("|");
    let g = groups.get(key);
    if (!g) {
      g = { key, type: e.type, createdAt: e.createdAt, oldPricePaise: e.oldPricePaise, newPricePaise: e.newPricePaise, sizes: [], events: [] };
      groups.set(key, g);
    }
    g.events.push(e);
  }
  const rank = (e: StockEventDTO) => (e.variantId !== null ? (variantOrder?.get(e.variantId) ?? 1e6) : -1);
  for (const g of groups.values()) {
    g.events.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
    g.sizes = [...new Set(g.events.map((e) => e.sizeLabel).filter((l): l is string => !!l))];
  }
  return [...groups.values()];
}

const isNumericSize = (l: string) => /^\d+(\.\d+)?$/.test(l.trim());

/** ["M"] -> "M", ["30"] -> "Size 30", ["30", "32"] -> "Sizes 30, 32", ["UK 8", "UK 9"] -> "UK 8, UK 9". */
export function sizeList(labels: string[]): string {
  if (!labels.length) return "";
  const allNumeric = labels.every(isNumericSize);
  const joined = labels.join(", ");
  if (!allNumeric) return joined;
  return `${labels.length === 1 ? "Size" : "Sizes"} ${joined}`;
}

const priceChange = (g: Pick<EventGroup, "oldPricePaise" | "newPricePaise">) =>
  g.oldPricePaise && g.newPricePaise ? ` ${formatPaise(g.oldPricePaise)} → ${formatPaise(g.newPricePaise)}` : "";

/** One history line for a group of same-moment events. `totalSizes` turns "S, M, L, XL" into "all sizes". */
export function eventGroupCopy(g: EventGroup, totalSizes?: number): { title: string; detail: string | null; tone: EventTone } {
  const sizes = sizeList(g.sizes);
  const allSizes = totalSizes !== undefined && totalSizes > 1 && g.sizes.length === totalSizes;
  const subject = sizes || "A size";
  const plural = g.sizes.length > 1;
  switch (g.type) {
    case "restock":
      return { title: allSizes ? "Every size back in stock" : `${subject} back in stock`, detail: null, tone: "mint" };
    case "sold_out":
      return { title: allSizes ? "Sold out in every size" : `${subject} sold out`, detail: null, tone: "muted" };
    case "price_drop":
      return {
        title: `Price dropped${priceChange(g)}`,
        detail: g.sizes.length ? (allSizes ? "All sizes" : g.sizes.join(", ")) : null,
        tone: "ink",
      };
    case "price_rise":
      return {
        title: `Price went up${priceChange(g)}`,
        detail: g.sizes.length ? (allSizes ? "All sizes" : g.sizes.join(", ")) : null,
        tone: "ink",
      };
    case "new_variant":
      return { title: `New size${plural ? "s" : ""} listed: ${g.sizes.join(", ") || "?"}`, detail: null, tone: "mint" };
    case "variant_removed":
      return { title: `${subject} removed from the listing`, detail: null, tone: "muted" };
    default:
      return { title: "Listing updated", detail: null, tone: "muted" };
  }
}

/** Single-event copy (kept for callers outside the history list). */
export function eventCopy(e: StockEventDTO): { title: string; tone: EventTone } {
  const [g] = groupEvents([e]);
  const c = eventGroupCopy(g!);
  return { title: c.detail ? `${c.title} · ${c.detail}` : c.title, tone: c.tone };
}

export function restockInsightLine(avgDays: number | null, total: number): string {
  if (avgDays !== null) {
    if (avgDays < 0.34) return "Restocks several times a day";
    if (avgDays < 1) return "Restocks more than once a day";
    const d = Math.round(avgDays);
    return `Restocks roughly every ${d} day${d === 1 ? "" : "s"}`;
  }
  if (total === 1) return "Restocked once so far";
  return "No restocks spotted yet";
}

/**
 * Typical gap between restocks, for people: never "0d". `avgDays` arrives rounded to 0.1 day
 * (~2.4 h), so short gaps are given as ranges rather than fake-precise minutes.
 */
export function restockGapLabel(avgDays: number | null): string | null {
  if (avgDays === null || !Number.isFinite(avgDays)) return null;
  if (avgDays < 0.05) return "Under an hour";
  if (avgDays < 0.3) return "A few hours";
  if (avgDays < 1) return "Under a day";
  if (avgDays < 1.5) return "About a day";
  if (avgDays < 14) return `About ${Math.round(avgDays)} days`;
  const w = Math.round(avgDays / 7);
  return `About ${w} week${w === 1 ? "" : "s"}`;
}
