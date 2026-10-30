import { formatPaise } from "@aagaya/shared";
import type { StockEventDTO, VariantDTO } from "./contracts";

/** A size counts as sold out if it's out of stock or vanished from the listing. */
export const isSoldOut = (v: Pick<VariantDTO, "inStock" | "isActive">) => !v.inStock || !v.isActive;

export function eventCopy(e: StockEventDTO): { title: string; tone: "volt" | "ink" | "mint" | "hot" | "muted" } {
  const size = e.sizeLabel ?? "A size";
  switch (e.type) {
    case "restock":
      return { title: `${size} back in stock`, tone: "volt" };
    case "sold_out":
      return { title: `${size} sold out`, tone: "muted" };
    case "price_drop":
      return {
        title: `Price dropped${e.oldPricePaise && e.newPricePaise ? ` ${formatPaise(e.oldPricePaise)} → ${formatPaise(e.newPricePaise)}` : ""}`,
        tone: "mint",
      };
    case "price_rise":
      return {
        title: `Price went up${e.oldPricePaise && e.newPricePaise ? ` ${formatPaise(e.oldPricePaise)} → ${formatPaise(e.newPricePaise)}` : ""}`,
        tone: "hot",
      };
    case "new_variant":
      return { title: `New size listed: ${size}`, tone: "ink" };
    case "variant_removed":
      return { title: `${size} removed from the listing`, tone: "muted" };
    default:
      return { title: "Listing updated", tone: "muted" };
  }
}

export function restockInsightLine(avgDays: number | null, total: number): string {
  if (avgDays !== null) {
    if (avgDays < 1) return "Restocks several times a day";
    const d = Math.round(avgDays);
    return `Restocks roughly every ${d} day${d === 1 ? "" : "s"}`;
  }
  if (total === 1) return "Restocked once so far";
  return "No restocks spotted yet";
}
