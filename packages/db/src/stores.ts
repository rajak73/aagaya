import { eq } from "drizzle-orm";
import type { StoreAdapterId } from "@aagaya/shared";
import type { DbOrTx } from "./client";
import { stores, type Store } from "./schema";

export interface StoreInput {
  slug: string;
  name: string;
  adapter: StoreAdapterId;
  domain: string;
  logoUrl?: string | null;
  accentColor?: string | null;
}

/**
 * Get a store by slug, creating it if missing. Throws if the slug already belongs to a different
 * domain: products must never be filed under (and fetched from) a look-alike store.
 */
export async function ensureStore(db: DbOrTx, input: StoreInput): Promise<Store> {
  const [existing] = await db.select().from(stores).where(eq(stores.slug, input.slug));
  if (existing) return assertSameDomain(existing, input);
  const [created] = await db
    .insert(stores)
    .values({
      slug: input.slug,
      name: input.name,
      adapter: input.adapter,
      domain: input.domain,
      logoUrl: input.logoUrl ?? null,
      accentColor: input.accentColor ?? null,
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  // Lost a race with a concurrent insert.
  const [row] = await db.select().from(stores).where(eq(stores.slug, input.slug));
  if (!row) throw new Error(`could not ensure store ${input.slug}`);
  return assertSameDomain(row, input);
}

function assertSameDomain(store: Store, input: StoreInput): Store {
  if (store.domain !== input.domain) {
    throw new Error(`store slug ${input.slug} belongs to ${store.domain}, not ${input.domain}`);
  }
  return store;
}
