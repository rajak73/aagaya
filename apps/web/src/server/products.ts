import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  products,
  sql,
  stockEvents,
  stores,
  variants,
  watches,
  type DbOrTx,
} from "@aagaya/db";
import type { ProductDTO, ProductPageDTO } from "@/lib/contracts";
import { toProductDTO, toStockEventDTO, type BuySource } from "./dto";

/** Active watches per variant, in one grouped query. */
export async function watcherCountsByVariant(db: DbOrTx, variantIds: number[]): Promise<Map<number, number>> {
  if (!variantIds.length) return new Map();
  const rows = await db
    .select({ variantId: watches.variantId, n: count() })
    .from(watches)
    .where(and(inArray(watches.variantId, variantIds), eq(watches.status, "active")))
    .groupBy(watches.variantId);
  return new Map(rows.map((r) => [r.variantId, r.n]));
}

/** Full ProductDTOs for many listings in three queries, whatever the count. */
export async function loadProductDTOs(
  db: DbOrTx,
  ids: number[],
  source: BuySource,
): Promise<Map<number, ProductDTO>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const [rows, vs, watchers] = await Promise.all([
    db.select().from(products).innerJoin(stores, eq(stores.id, products.storeId)).where(inArray(products.id, unique)),
    db.select().from(variants).where(inArray(variants.productId, unique)).orderBy(asc(variants.sortOrder), asc(variants.id)),
    db
      .select({ variantId: watches.variantId, n: count() })
      .from(watches)
      .where(and(inArray(watches.productId, unique), eq(watches.status, "active")))
      .groupBy(watches.variantId),
  ]);
  const watchersByVariant = new Map(watchers.map((w) => [w.variantId, w.n]));
  const variantsByProduct = Map.groupBy(vs, (v) => v.productId);
  return new Map(
    rows.map((r) => [
      r.products.id,
      toProductDTO(r.products, r.stores, variantsByProduct.get(r.products.id) ?? [], watchersByVariant, source),
    ]),
  );
}

export async function loadProductDTO(db: DbOrTx, id: number, source: BuySource): Promise<ProductDTO | null> {
  return (await loadProductDTOs(db, [id], source)).get(id) ?? null;
}

const HISTORY_LIMIT = 50;
const DAY_MS = 86_400_000;

/** GET /api/products/:id */
export async function getProductPage(db: DbOrTx, id: number): Promise<ProductPageDTO | null> {
  const [product, history, [insight]] = await Promise.all([
    loadProductDTO(db, id, "product_page"),
    db
      .select({ event: stockEvents, sizeLabel: variants.sizeLabel })
      .from(stockEvents)
      .leftJoin(variants, eq(variants.id, stockEvents.variantId))
      .where(eq(stockEvents.productId, id))
      .orderBy(desc(stockEvents.createdAt), desc(stockEvents.id))
      .limit(HISTORY_LIMIT),
    // Sizes restocked by the same check share a timestamp (one transaction), so gaps are measured
    // between distinct restock moments, not between sizes that came back together.
    db
      .select({
        total: count(),
        moments: sql<number>`count(distinct ${stockEvents.createdAt})::int`,
        first: sql<Date | null>`min(${stockEvents.createdAt})`.mapWith(stockEvents.createdAt),
        last: sql<Date | null>`max(${stockEvents.createdAt})`.mapWith(stockEvents.createdAt),
      })
      .from(stockEvents)
      .where(and(eq(stockEvents.productId, id), eq(stockEvents.type, "restock"))),
  ]);
  if (!product) return null;

  const total = insight?.total ?? 0;
  const moments = insight?.moments ?? 0;
  const first = insight?.first ?? null;
  const last = insight?.last ?? null;
  const avgDays =
    moments >= 2 && first && last
      ? Math.round(((last.getTime() - first.getTime()) / (moments - 1) / DAY_MS) * 10) / 10
      : null;

  return {
    product,
    history: history.map((h) => toStockEventDTO(h.event, h.sizeLabel)),
    restockInsight: { totalRestocks: total, lastRestockAt: last ? last.toISOString() : null, avgDaysBetweenRestocks: avgDays },
  };
}
