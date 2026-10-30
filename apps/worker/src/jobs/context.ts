import type { StockEventType, StoreAdapterId } from "@aagaya/shared";
import { displayColor, type AlertContext, type AlertKind } from "../messages";

/** The listing/size/event columns both fanout and send need to describe an alert. */
export interface AlertSource {
  eventType: StockEventType | null;
  oldPricePaise: number | null;
  newPricePaise: number | null;
  productTitle: string | null;
  brand: string | null;
  colorLabel: string | null;
  productPricePaise: number | null;
  productMrpPaise: number | null;
  storeName: string | null;
  storeAdapter: StoreAdapterId | null;
  sizeLabel: string | null;
  variantColorLabel: string | null;
  variantOptionValues: Record<string, string> | null;
  variantPricePaise: number | null;
  variantMrpPaise: number | null;
}

export const isAlertKind = (t: StockEventType | null | undefined): t is AlertKind => t === "restock" || t === "price_drop";

/** Live size price first: it is what the user will pay when they tap through. */
export const currentPrice = (s: AlertSource): number | null =>
  s.variantPricePaise ?? s.newPricePaise ?? s.productPricePaise;

export function toAlertContext(s: AlertSource, targetPricePaise: number | null): AlertContext | null {
  if (!isAlertKind(s.eventType) || !s.productTitle || !s.sizeLabel || !s.storeName) return null;
  return {
    kind: s.eventType,
    productTitle: s.productTitle,
    brand: s.brand,
    colorLabel: displayColor(s.colorLabel, {
      colorLabel: s.variantColorLabel,
      sizeLabel: s.sizeLabel,
      optionValues: s.variantOptionValues,
    }),
    sizeLabel: s.sizeLabel,
    storeName: s.storeName,
    pricePaise: currentPrice(s),
    oldPricePaise: s.eventType === "price_drop" ? s.oldPricePaise : null,
    mrpPaise: s.variantMrpPaise ?? s.productMrpPaise,
    targetPricePaise,
  };
}

/**
 * Who gets alerted for an event.
 * restock:    every active watch, except those whose price cap is below the current price
 *             (or can't be checked because the price is unknown).
 * price_drop: only watches with a price cap that the current price now meets.
 */
export function isEligible(kind: AlertKind, pricePaise: number | null, maxPricePaise: number | null): boolean {
  if (kind === "restock") return maxPricePaise == null || (pricePaise != null && pricePaise <= maxPricePaise);
  return maxPricePaise != null && pricePaise != null && pricePaise <= maxPricePaise;
}

/** Web push tag: a newer alert for the same size replaces the older one instead of stacking. */
export const pushTag = (variantId: number | null) => (variantId ? `aagaya-size-${variantId}` : null);
