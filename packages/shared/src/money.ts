/** All money is stored as integer paise to avoid float rounding. */
export const rupeesToPaise = (rupees: number): number => Math.round(rupees * 100);

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

/** 129900 -> "₹1,299". Returns "" for null/undefined. */
export function formatPaise(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "";
  return inr.format(Math.round(paise / 100));
}

/** Whole-number discount percentage, or null when there is no real discount. */
export function discountPercent(pricePaise: number | null | undefined, mrpPaise: number | null | undefined): number | null {
  if (!pricePaise || !mrpPaise || mrpPaise <= pricePaise) return null;
  return Math.round(((mrpPaise - pricePaise) / mrpPaise) * 100);
}
