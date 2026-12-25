/**
 * "Puma" + "Puma Skyrocket Lite 2" -> "Puma Skyrocket Lite 2" (stores often repeat the brand in the
 * title); "Gully Sole" + "Court Classic" -> "Gully Sole Court Classic". Used by the web app and alert copy.
 */
export function productDisplayName(brand: string | null | undefined, title: string): string {
  const b = brand?.trim();
  const t = title.trim();
  if (!b) return t;
  return t.toLowerCase().startsWith(b.toLowerCase()) ? t : `${b} ${t}`;
}

// Option names that are just another scale of the size (Myntra lists "UK", "US", "EURO" per size).
const SIZE_OPTION = /size|^(?:uk|us|eu|euro?|ind?|fr|jp|cm)$/i;

/**
 * The colour to name for a size: the listing's own colour when it has a single one; otherwise what
 * sets this size row apart from the listing's other rows, i.e. the variant's colour plus any other
 * non-size option ("Almond Buff", "Almond Buff / Oversized"). Without it, "Size M is back" on a
 * 17-colour hoodie doesn't say which M.
 */
export function displayColor(
  productColorLabel: string | null,
  variant: { colorLabel: string | null; sizeLabel: string; optionValues: Record<string, string> | null },
): string | null {
  if (productColorLabel?.trim()) return productColorLabel.trim();
  // Listings without a size option put their other options in the size label already.
  const inSize = new Set(variant.sizeLabel.split(" / ").map((s) => s.trim().toLowerCase()));
  const parts: string[] = [];
  const add = (value: string | null | undefined) => {
    const v = value?.trim();
    if (v && !inSize.has(v.toLowerCase()) && !parts.some((p) => p.toLowerCase() === v.toLowerCase())) parts.push(v);
  };
  add(variant.colorLabel);
  for (const [name, value] of Object.entries(variant.optionValues ?? {})) if (!SIZE_OPTION.test(name)) add(value);
  return parts.length ? parts.join(" / ") : null;
}
