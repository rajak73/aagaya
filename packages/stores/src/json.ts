import { rupeesToPaise } from "@aagaya/shared";

/**
 * Tolerant accessors for upstream JSON. Store payloads are undocumented and drift over time,
 * so adapters read fields through these instead of trusting a static type.
 */

export type JsonObject = Record<string, unknown>;

export const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

/** Nested object at `key`, or an empty object. */
export const obj = (v: unknown, key: string): JsonObject => {
  const child = isObject(v) ? v[key] : undefined;
  return isObject(child) ? child : {};
};

export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Trimmed non-empty string, or undefined. */
export const str = (v: unknown): string | undefined => {
  if (typeof v === "string") return v.trim() || undefined;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
};

/** Finite number (numeric strings accepted), or undefined. */
export const num = (v: unknown): number | undefined => {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
};

/** Non-negative rupee amount (number or numeric string) as integer paise, or undefined. */
export const paiseFromRupees = (rupees: unknown): number | undefined => {
  const n = num(rupees);
  return n === undefined || n < 0 ? undefined : rupeesToPaise(n);
};

/**
 * Parse the object literal assigned to a global in an inline script, e.g.
 * `window.__myx = {...}</script>`. Scans for the matching brace (string-aware) instead of
 * relying on what follows, so `;`, `</script>` or a second statement don't matter.
 */
export function extractAssignedJson(html: string, name: string): unknown {
  const re = new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=\\s*`, "g");
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const start = m.index + m[0].length;
    if (html[start] !== "{") continue;
    const end = matchingBrace(html, start);
    if (end === -1) continue;
    try {
      return JSON.parse(html.slice(start, end + 1));
    } catch {
      // Not plain JSON (e.g. a JS expression); keep looking.
    }
  }
  return undefined;
}

function matchingBrace(s: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (inString) {
      if (c === 92 /* \ */) i++;
      else if (c === 34 /* " */) inString = false;
      continue;
    }
    if (c === 34) inString = true;
    else if (c === 123 /* { */ || c === 91 /* [ */) depth++;
    else if (c === 125 /* } */ || c === 93 /* ] */) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}
