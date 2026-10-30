import type { StoreAdapterId } from "@aagaya/shared";
import type { StoreDTO } from "./contracts";

/** Shown only if the API has no stores yet (fresh DB), so the landing never looks empty. */
export const FALLBACK_STORES: StoreDTO[] = [
  { slug: "myntra", name: "Myntra", domain: "myntra.com", adapter: "myntra", logoUrl: null, accentColor: "#ff3f6c" },
  { slug: "ajio", name: "AJIO", domain: "ajio.com", adapter: "ajio", logoUrl: null, accentColor: "#2c4152" },
  {
    slug: "shopify",
    name: "Sneaker boutiques",
    domain: "Shopify-powered shops",
    adapter: "shopify",
    logoUrl: null,
    accentColor: "#ff7a1a",
  },
  { slug: "demo", name: "AaGaya Demo Store", domain: "aagaya demo", adapter: "demo", logoUrl: "/demo/logo.svg", accentColor: "#c6ff3d" },
];

export const ADAPTER_LABEL: Record<StoreAdapterId, string> = {
  myntra: "Fashion",
  ajio: "Fashion",
  shopify: "Sneakers & streetwear",
  demo: "Try it free",
};

const DEFAULT_ACCENT = "#121210";

function hexToRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().replace("#", "");
  const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance([r, g, b]: [number, number, number]) {
  const ch = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Store accent colour plus a text colour with AA contrast on top of it. */
export function storeColors(accent: string | null | undefined) {
  const bg = accent && hexToRgb(accent) ? accent : DEFAULT_ACCENT;
  const rgb = hexToRgb(bg)!;
  const L = luminance(rgb);
  const onInk = (L + 0.05) / (0.0062 + 0.05);
  const onWhite = 1.05 / (L + 0.05);
  return { bg, fg: onInk >= onWhite ? "#121210" : "#ffffff" };
}

export function storeInitials(name: string) {
  const words = name.replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** True for missing or near-black accents (generic Shopify defaults) — callers can pick a livelier colour. */
export function isNeutralAccent(accent: string | null | undefined): boolean {
  const rgb = accent ? hexToRgb(accent) : null;
  return !rgb || luminance(rgb) < 0.02;
}
