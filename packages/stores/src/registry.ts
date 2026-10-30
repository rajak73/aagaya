// TODO(stores agent): implement. This stub only fixes the exported signatures.
import type { StoreAdapterId } from "@aagaya/shared";
import type { FetchContext, KnownStore, ParsedProductUrl, ProductSnapshot, StoreAdapter } from "./types";

/** Stores seeded into the DB and shown on the landing page. */
export const KNOWN_STORES: KnownStore[] = [];

export function getAdapter(id: StoreAdapterId): StoreAdapter {
  throw new Error(`adapter ${id} not implemented yet`);
}

/**
 * Parse any pasted text (may contain extra words or a share message) into a listing reference.
 * Returns null if no supported store link is found. No network I/O.
 */
export function parseProductUrl(input: string, ctx?: FetchContext): ParsedProductUrl | null {
  void input;
  void ctx;
  return null;
}

/** Fetch a listing snapshot through its adapter. Throws StoreFetchError. */
export async function fetchProduct(parsed: ParsedProductUrl, ctx?: FetchContext): Promise<ProductSnapshot> {
  return getAdapter(parsed.adapter).fetchProduct(parsed, ctx);
}
