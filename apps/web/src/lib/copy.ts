import type { ClientErrorCode } from "./api";

export interface ErrorCopy {
  title: string;
  body: string;
  /** Show a "try again" button (transient problems). */
  retry?: boolean;
  /** Show the paste box again (the link itself was the problem). */
  repaste?: boolean;
  /** Show the supported-store list. */
  stores?: boolean;
}

const URLISH = /^(https?:\/\/)?(localhost|[a-z0-9-]+(\.[a-z0-9-]+)+)(:\d+)?([/?#]|$)/i;

/**
 * Host of the first link-looking word in pasted text ("Check this out! https://…"), or null.
 * Words are pre-filtered because server (Node) and browser URL parsers disagree on junk like
 * "not a link", which would otherwise cause a hydration mismatch.
 */
export function hostOf(text: string): string | null {
  const word = text.trim().split(/\s+/).find((w) => URLISH.test(w));
  if (!word) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(word) ? word : `https://${word}`);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Friendly copy for POST /api/products/resolve failures. `message` is the API's error message. */
export function resolveErrorCopy(code: ClientErrorCode, url: string, message?: string): ErrorCopy {
  const host = hostOf(url);
  switch (code) {
    case "INVALID_URL":
    case "BAD_REQUEST":
      // A store we track, but a page that isn't one product (category, search, home...).
      if (message && /not a product/i.test(message)) {
        return { title: "Yeh product page nahi hai", body: message, repaste: true };
      }
      return {
        title: "Yeh link nahi lag raha",
        body: "Paste the full product link — it starts with https:// and opens the product page. In the Myntra or AJIO app, tap Share → Copy link.",
        repaste: true,
      };
    case "UNSUPPORTED_STORE":
      return {
        title: host ? `We don't track ${host} yet` : "We don't track that store yet",
        body: "We've noted your vote — the most-asked-for stores get added first. Here's where AaGaya works today, or try the demo store to see how alerts feel.",
        repaste: true,
        stores: true,
      };
    case "PRODUCT_NOT_FOUND":
      return {
        title: "Listing gayab hai",
        body: "The store says this product doesn't exist anymore. Double-check the link, or find the product again on the store and copy a fresh link.",
        repaste: true,
      };
    case "STORE_BLOCKED":
      return {
        title: host ? `${host} is being shy right now` : "The store is being shy right now",
        body: "The store is temporarily blocking our checks. Give it a minute and try again — your link is fine.",
        retry: true,
      };
    case "UPSTREAM_ERROR":
      return {
        title: "Store se jawab nahi aaya",
        body: "We couldn't read that product page just now. Stores hiccup sometimes — try again in a bit.",
        retry: true,
      };
    case "RATE_LIMITED":
      return {
        title: "Thoda slow, champ",
        body: "That's a lot of links in a minute. Wait a few seconds and try again.",
        retry: true,
      };
    case "NETWORK":
      return {
        title: "You're offline?",
        body: "We couldn't reach AaGaya. Check your internet and try again.",
        retry: true,
      };
    default:
      return {
        title: "Kuch gadbad ho gayi",
        body: "Something broke on our side. Try again — if it keeps happening, try another link.",
        retry: true,
      };
  }
}

export const LOADING_LINES = [
  "Store se pooch rahe hain…",
  "Sizes gin rahe hain…",
  "Price check kar rahe hain…",
  "Shoebox khol rahe hain…",
  "Almost there…",
];
