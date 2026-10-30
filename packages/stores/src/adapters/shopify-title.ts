/**
 * Shopify titles are whatever the merchant typed, e.g. Superkicks'
 * "ADIDAS | PW ADISTAR JELLYFISH { WHITE/WHITE/WHITE". Clean them up conservatively so alerts read
 * "adidas Originals PW Adistar Jellyfish (White/White/White)": only patterns that are clearly noise
 * are touched, and anything ambiguous is left as the store wrote it.
 */

export interface CleanTitle {
  title: string;
  /** Trailing colourway lifted out of the title, when asked for and obvious. */
  colorway: string | null;
}

export function cleanShopifyTitle(raw: string, vendor: string | undefined, opts: { extractColorway: boolean }): CleanTitle {
  let title = squash(raw);
  title = dropVendorPrefix(title, vendor);
  const { text, tail } = stripUnbalancedBrackets(title);
  title = trimSeparators(text);

  let colorway: string | null = null;
  if (opts.extractColorway) {
    const found = trailingColorway(title, tail);
    if (found) {
      title = found.rest;
      colorway = found.colorway;
    }
  }

  if (isAllCaps(title)) title = titleCase(title);
  if (colorway && isAllCaps(colorway)) colorway = titleCase(colorway);
  return { title: title || squash(raw), colorway };
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const trimSeparators = (s: string) => squash(s).replace(/^[|\-–—:,\s]+|[|\-–—:,\s]+$/g, "");
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** "ADIDAS | PW …" with vendor "adidas Originals" -> "PW …". Only when the prefix repeats the vendor. */
function dropVendorPrefix(title: string, vendor: string | undefined): string {
  if (!vendor) return title;
  const m = /^(.{1,60}?)\s+[|\-–—]\s+(.+)$/.exec(title);
  if (!m) return title;
  const prefix = words(m[1]!);
  const brand = words(vendor);
  if (!prefix || !brand) return title;
  // The prefix is the vendor, or the vendor's leading word(s) ("adidas" for "adidas Originals").
  return prefix === brand || brand.startsWith(`${prefix} `) ? m[2]! : title;
}

const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

/**
 * Remove brackets without a partner. `tail` is the text after the last unmatched opening bracket
 * when it ran to the end of the title ("… { WHITE/WHITE/WHITE": a truncated colourway).
 */
function stripUnbalancedBrackets(title: string): { text: string; tail: string | null } {
  const stack: number[] = [];
  const drop = new Set<number>();
  for (let i = 0; i < title.length; i++) {
    const c = title[i]!;
    if (c === "(" || c === "[" || c === "{") stack.push(i);
    else if (c in PAIRS) {
      const open = stack.at(-1);
      if (open !== undefined && title[open] === PAIRS[c]) stack.pop();
      else drop.add(i);
    }
  }
  for (const i of stack) drop.add(i);
  if (!drop.size) return { text: title, tail: null };
  const lastOpen = stack.at(-1);
  const tail = lastOpen !== undefined ? squash(title.slice(lastOpen + 1).replace(/[()[\]{}]/g, " ")) || null : null;
  const text = [...title].filter((_, i) => !drop.has(i)).join("");
  return { text: squash(text), tail };
}

// Colour words seen in sneaker/streetwear colourways. A candidate counts only if every word is one of these.
const COLOURS = new Set(
  (
    "black white red blue green grey gray navy olive beige cream brown pink purple yellow orange maroon tan khaki " +
    "ivory silver gold charcoal teal multi multicolor multicolour lavender lilac mint peach sand stone bone sail " +
    "volt wine rust mustard burgundy coral turquoise indigo violet magenta cyan aqua camel taupe ecru chalk " +
    "smoke ash slate jade sage forest royal sky denim cognac chocolate coffee mocha caramel copper bronze"
  ).split(" "),
);
const MODIFIERS = new Set(
  "light dark pale deep bright washed core cloud triple off neon metallic matte heather pastel dusty faded".split(" "),
);

function isColorway(s: string): boolean {
  const parts = words(s).split(" ").filter(Boolean);
  if (!parts.length || s.length > 40) return false;
  return parts.every((w) => COLOURS.has(w) || MODIFIERS.has(w)) && parts.some((w) => COLOURS.has(w));
}

/** A trailing colourway: after the last " - ", the unclosed bracket's tail, or a final "A/B/C" run. */
function trailingColorway(title: string, tail: string | null): { rest: string; colorway: string } | null {
  const take = (rest: string, colorway: string) => {
    const r = trimSeparators(rest);
    return r.length >= 2 ? { rest: r, colorway: squash(colorway) } : null;
  };

  const dash = title.lastIndexOf(" - ");
  if (dash > 0 && isColorway(title.slice(dash + 3))) return take(title.slice(0, dash), title.slice(dash + 3));
  if (tail && isColorway(tail) && title.endsWith(tail)) return take(title.slice(0, -tail.length), tail);

  // "PW ADISTAR JELLYFISH WHITE/WHITE/WHITE": the slash-joined colour words at the end.
  const tokens = title.split(" ");
  let start = tokens.length;
  while (start > 0 && isColorway(tokens[start - 1]!.replace(/\//g, " "))) start--;
  const run = tokens.slice(start).join(" ");
  if (start === tokens.length || !run.includes("/")) return null;
  return take(tokens.slice(0, start).join(" "), run);
}

const isAllCaps = (s: string) => /\p{Lu}/u.test(s) && !/\p{Ll}/u.test(s) && (s.match(/\p{Lu}/gu)?.length ?? 0) >= 4;

// Short words that read as words, not acronyms. Every other 1–2 letter token ("PW", "OG", "NB") stays upper case.
const SMALL_WORDS: Record<string, string> = {
  HI: "Hi", LO: "Lo", OF: "Of", ON: "On", IN: "In", TO: "To", BY: "By", UP: "Up", MY: "My", AN: "An", AT: "At", OR: "Or",
  X: "x", // collabs: "Nike x Sacai"
};

/** "PW ADISTAR JELLYFISH" -> "PW Adistar Jellyfish"; "MEN'S T-SHIRT" -> "Men's T-Shirt"; "NMD", "AJ1" stay. */
export function titleCase(s: string): string {
  let first = true;
  return s.replace(/[\p{L}\p{N}']+/gu, (tok) => {
    const out = caseToken(tok, first);
    first = false;
    return out;
  });
}

function caseToken(tok: string, first: boolean): string {
  if (/\p{N}/u.test(tok)) return tok; // model numbers: "AJ1", "990V6", "2002R"
  const small = SMALL_WORDS[tok];
  if (small) return first ? small.toUpperCase().slice(0, 1) + small.slice(1) : small;
  if (tok.length <= 2) return tok;
  if (!/[AEIOUY]/.test(tok)) return tok; // no vowels: an acronym ("NMD", "XLG", "CDG")
  return tok[0]! + tok.slice(1).toLowerCase();
}
