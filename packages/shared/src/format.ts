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
