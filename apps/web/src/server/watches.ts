import {
  and,
  count,
  desc,
  eq,
  inArray,
  ne,
  products,
  refreshWatcherCount,
  sql,
  stores,
  variants,
  watches,
  type Database,
  type DbOrTx,
  type Variant,
} from "@aagaya/db";
import type { SQL } from "drizzle-orm";
import type { CreateWatchesBody, UpdateWatchBody, UserDTO, WatchDTO } from "@/lib/contracts";
import { formatPaise } from "@aagaya/shared";
import { byStoreOrder, toProductSummaryDTO, toVariantDTO, toWatchDTO } from "./dto";
import { AppError } from "./errors";
import { watcherCountsByVariant } from "./products";

/** Abuse guard: nobody legitimately waits on more sizes than this at once. */
export const MAX_WATCHES_PER_USER = 200;

async function loadWatchDTOs(db: DbOrTx, where: SQL | undefined): Promise<WatchDTO[]> {
  const rows = await db
    .select({ watch: watches, product: products, store: stores, variant: variants })
    .from(watches)
    .innerJoin(products, eq(products.id, watches.productId))
    .innerJoin(stores, eq(stores.id, products.storeId))
    .innerJoin(variants, eq(variants.id, watches.variantId))
    .where(where)
    .orderBy(desc(watches.createdAt), desc(watches.id));
  const counts = await watcherCountsByVariant(db, [...new Set(rows.map((r) => r.variant.id))]);
  return rows.map((r) =>
    toWatchDTO(
      r.watch,
      toProductSummaryDTO(r.product, r.store, "dashboard"),
      toVariantDTO(r.variant, counts.get(r.variant.id) ?? 0),
    ),
  );
}

/** GET /api/watches: newest first, cancelled ones excluded. */
export function listWatches(db: DbOrTx, user: UserDTO): Promise<WatchDTO[]> {
  return loadWatchDTOs(db, and(eq(watches.userId, user.id), ne(watches.status, "cancelled")));
}

/** Out of stock, or a price target below what it costs now. */
function isWatchable(v: Variant, listingPrice: number | null, maxPricePaise: number | null): boolean {
  if (!v.inStock) return true;
  const price = v.pricePaise ?? listingPrice;
  return maxPricePaise !== null && price !== null && maxPricePaise < price;
}

/**
 * POST /api/watches. Idempotent per (user, variant): re-posting re-arms the watch and, if
 * maxPricePaise is given, updates it. Returns the watches in store size order.
 */
export async function createWatches(db: Database, user: UserDTO, body: CreateWatchesBody): Promise<WatchDTO[]> {
  const variantIds = [...new Set(body.variantIds)];

  const ordered = await db.transaction(async (tx) => {
    const [product] = await tx.select().from(products).where(eq(products.id, body.productId));
    if (!product) throw new AppError("NOT_FOUND", "Product not found");

    const vs = await tx
      .select()
      .from(variants)
      .where(and(eq(variants.productId, product.id), inArray(variants.id, variantIds)));
    if (vs.length !== variantIds.length) throw new AppError("BAD_REQUEST", "Some of those sizes don't belong to this product");

    const existing = await tx
      .select({ variantId: watches.variantId, status: watches.status, maxPricePaise: watches.maxPricePaise })
      .from(watches)
      .where(and(eq(watches.userId, user.id), inArray(watches.variantId, variantIds)));
    const existingByVariant = new Map(existing.map((w) => [w.variantId, w]));

    for (const v of vs) {
      const maxPrice = body.maxPricePaise !== undefined ? body.maxPricePaise : (existingByVariant.get(v.id)?.maxPricePaise ?? null);
      if (!isWatchable(v, product.pricePaise, maxPrice)) {
        const price = v.pricePaise ?? product.pricePaise;
        throw new AppError(
          "NOT_WATCHABLE",
          maxPrice !== null && price !== null
            ? `${v.sizeLabel} is in stock at ${formatPaise(price)}; set a target below that`
            : `${v.sizeLabel} is in stock right now; set a target price to get a price-drop alert`,
        );
      }
    }

    const added = variantIds.filter((id) => {
      const w = existingByVariant.get(id);
      return !w || w.status === "cancelled";
    }).length;
    if (added) {
      const [{ n } = { n: 0 }] = await tx
        .select({ n: count() })
        .from(watches)
        .where(and(eq(watches.userId, user.id), ne(watches.status, "cancelled")));
      if (n + added > MAX_WATCHES_PER_USER) {
        throw new AppError("BAD_REQUEST", `You can watch up to ${MAX_WATCHES_PER_USER} sizes at a time; remove some first`);
      }
    }

    await tx
      .insert(watches)
      .values(
        vs.map((v) => ({
          userId: user.id,
          productId: product.id,
          variantId: v.id,
          status: "active" as const,
          maxPricePaise: body.maxPricePaise ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: [watches.userId, watches.variantId],
        set: {
          status: "active",
          updatedAt: sql`now()`,
          ...(body.maxPricePaise !== undefined ? { maxPricePaise: sql`excluded.max_price_paise` } : {}),
        },
      });
    await refreshWatcherCount(tx, product.id);
    return [...vs].sort(byStoreOrder).map((v) => v.id);
  });

  const dtos = await loadWatchDTOs(db, and(eq(watches.userId, user.id), inArray(watches.variantId, ordered)));
  const byVariant = new Map(dtos.map((w) => [w.variant.id, w]));
  return ordered.map((id) => byVariant.get(id)).filter((w): w is WatchDTO => !!w);
}

/** Lock one of the caller's live watches. Someone else's (or a deleted) watch is a 404, never a 403. */
async function lockOwnWatch(tx: DbOrTx, user: UserDTO, id: number, opts: { includeCancelled?: boolean } = {}) {
  const [w] = await tx
    .select()
    .from(watches)
    .where(
      and(
        eq(watches.id, id),
        eq(watches.userId, user.id),
        opts.includeCancelled ? undefined : ne(watches.status, "cancelled"),
      ),
    )
    .for("update");
  if (!w) throw new AppError("NOT_FOUND", "Watch not found");
  return w;
}

/** PATCH /api/watches/:id: pause / resume / re-arm / change the price target. */
export async function updateWatch(db: Database, user: UserDTO, id: number, body: UpdateWatchBody): Promise<WatchDTO> {
  await db.transaction(async (tx) => {
    const w = await lockOwnWatch(tx, user, id);
    await tx
      .update(watches)
      .set({
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.maxPricePaise !== undefined ? { maxPricePaise: body.maxPricePaise } : {}),
        updatedAt: sql`now()`,
      })
      .where(eq(watches.id, w.id));
    await refreshWatcherCount(tx, w.productId);
  });
  const [dto] = await loadWatchDTOs(db, eq(watches.id, id));
  if (!dto) throw new AppError("NOT_FOUND", "Watch not found");
  return dto;
}

/** DELETE /api/watches/:id: soft delete (kept for analytics). Repeating it is a no-op. */
export async function deleteWatch(db: Database, user: UserDTO, id: number): Promise<void> {
  await db.transaction(async (tx) => {
    const w = await lockOwnWatch(tx, user, id, { includeCancelled: true });
    if (w.status === "cancelled") return;
    await tx.update(watches).set({ status: "cancelled", updatedAt: sql`now()` }).where(eq(watches.id, w.id));
    await refreshWatcherCount(tx, w.productId);
  });
}
