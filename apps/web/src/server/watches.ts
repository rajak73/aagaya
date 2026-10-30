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

/** Out of stock (or gone from the listing), or a price target below what it costs now. */
function isWatchable(v: Variant, listingPrice: number | null, maxPricePaise: number | null): boolean {
  if (!v.inStock || !v.isActive) return true;
  const price = v.pricePaise ?? listingPrice;
  return maxPricePaise !== null && price !== null && maxPricePaise < price;
}

function assertWatchable(v: Variant, listingPrice: number | null, maxPricePaise: number | null) {
  if (isWatchable(v, listingPrice, maxPricePaise)) return;
  const price = v.pricePaise ?? listingPrice;
  throw new AppError(
    "NOT_WATCHABLE",
    maxPricePaise !== null && price !== null
      ? `${v.sizeLabel} is in stock at ${formatPaise(price)}; set a target below that`
      : `${v.sizeLabel} is in stock right now; set a target price to get a price-drop alert`,
  );
}

/**
 * POST /api/watches. Idempotent per (user, variant): re-posting re-arms the watch and, if
 * maxPricePaise is given, updates it. Returns the watches in store size order.
 */
export async function createWatches(db: Database, user: UserDTO, body: CreateWatchesBody): Promise<WatchDTO[]> {
  const variantIds = [...new Set(body.variantIds)];

  const ordered = await db.transaction(async (tx) => {
    // Lock the listing first (lock order: products row, then variants/watches) so a concurrent
    // check can't flip stock between our watchability check and the insert.
    const [product] = await tx.select().from(products).where(eq(products.id, body.productId)).for("update");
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
      assertWatchable(v, product.pricePaise, maxPrice);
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

/**
 * Lock one of the caller's watches together with its listing, in the global lock order (products
 * row first, then the watch). Someone else's (or a deleted) watch is a 404, never a 403.
 */
async function lockOwnWatch(tx: DbOrTx, user: UserDTO, id: number, opts: { includeCancelled?: boolean } = {}) {
  const own = (extra?: SQL) =>
    and(eq(watches.id, id), eq(watches.userId, user.id), opts.includeCancelled ? undefined : ne(watches.status, "cancelled"), extra);
  const [peek] = await tx.select({ productId: watches.productId }).from(watches).where(own());
  if (!peek) throw new AppError("NOT_FOUND", "Watch not found");
  const [product] = await tx.select().from(products).where(eq(products.id, peek.productId)).for("update");
  const [w] = await tx.select().from(watches).where(own()).for("update");
  if (!w || !product) throw new AppError("NOT_FOUND", "Watch not found");
  return { watch: w, product };
}

/**
 * PATCH /api/watches/:id: pause / resume / re-arm / change the price target. Arming a watch
 * (status -> active) or changing its target re-applies the create rule: an in-stock size needs a
 * target below today's price (NOT_WATCHABLE otherwise), so a watch never sits "active" on a size
 * that is already buyable and would never fire.
 */
export async function updateWatch(db: Database, user: UserDTO, id: number, body: UpdateWatchBody): Promise<WatchDTO> {
  await db.transaction(async (tx) => {
    const { watch: w, product } = await lockOwnWatch(tx, user, id);
    if (body.status === "active" || body.maxPricePaise !== undefined) {
      const [v] = await tx.select().from(variants).where(eq(variants.id, w.variantId));
      if (!v) throw new AppError("NOT_FOUND", "That size is gone from the listing");
      const maxPrice = body.maxPricePaise !== undefined ? body.maxPricePaise : w.maxPricePaise;
      assertWatchable(v, product.pricePaise, maxPrice);
    }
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
    const { watch: w } = await lockOwnWatch(tx, user, id, { includeCancelled: true });
    if (w.status === "cancelled") return;
    await tx.update(watches).set({ status: "cancelled", updatedAt: sql`now()` }).where(eq(watches.id, w.id));
    await refreshWatcherCount(tx, w.productId);
  });
}
