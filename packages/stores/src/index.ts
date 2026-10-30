// Public API of @aagaya/stores. Implementation: see adapters/ and registry.ts.
export * from "./types";
export { parseProductUrl, fetchProduct, KNOWN_STORES, getAdapter } from "./registry";
