// Public API of @aagaya/stores. Implementation: see adapters/ and registry.ts.
export * from "./types";
export { parseProductUrl, fetchProduct, KNOWN_STORES, getAdapter } from "./registry";
export { resolveProductUrl } from "./resolve";
/** Every URL found in pasted text (scheme added if missing). Lets callers tell "no link" from "unsupported store". */
export { extractUrls } from "./url";
