import { and, eq, inArray, sql } from "drizzle-orm";
import type { ProductSnapshot, StoreFetchErrorKind, VariantSnapshot } from "@aagaya/stores";
import {
  NOT_FOUND_GIVE_UP_AFTER,
  nextCheckDelaySec,
  type ProductStatus,
  type StockEventType,
  type StoreAdapterId,
} from "@aagaya/shared";
import type { Database, DbOrTx } from "./client";
import { products, stockEvents, variants, type Variant } from "./schema";

export interface AppliedEvent {
  id: number;
  type: StockEventType;
  variantId: number | null;
}

export interface ApplySnapshotResult {
  productId: number;
  /** True if this call created the listing row. */
  created: boolean;
  /** True if a newer snapshot was already applied; nothing was changed. */
  stale: boolean;
  events: AppliedEvent[];
  watcherCount: number;
}

interface PendingEvent {
  variantKey: string;
  type: StockEventType;
  oldPricePaise?: number | null;
  newPricePaise?: number | null;
}

/**
 * Write a fetched snapshot and turn the differences into stock_events.
 *
 * Concurrency: the listing row is locked (SELECT … FOR UPDATE, or the insert) until commit, so two
 * concurrent calls for the same listing (e.g. a user resolving a link while the worker checks
 * it) run one after the other, and the second diffs against the first's committed state.
 * Each transition is therefore recorded exactly once.
 *
 * Callers must enqueue a fanout job for every returned event whose type is in ALERTING_EVENT_TYPES.
 */
export async function applySnapshot(
  db: Database,
  input: { storeId: number; adapter: StoreAdapterId; snapshot: ProductSnapshot },
): Promise<ApplySnapshotResult> {
  const snap = input.snapshot;
  const listingPrice = snap.pricePaise ?? minPrice(snap.variants);

  return db.transaction(async (tx) => {
    // Lock the existing listing row; insert only when it's new. (An upsert here would consume a
    // products.id sequence value on every check, and ids appear in public /p/:id URLs.)
    const lockExisting = () =>
      tx
        .select({ id: products.id, lastSuccessAt: products.lastSuccessAt, watcherCount: products.watcherCount })
        .from(products)
        .where(and(eq(products.storeId, input.storeId), eq(products.externalId, snap.externalId)))
        .for("update");
    let [found] = await lockExisting();
    let created = false;
    if (!found) {
      const [inserted] = await tx
        .insert(products)
        .values({
          storeId: input.storeId,
          externalId: snap.externalId,
          url: snap.canonicalUrl,
          title: snap.title,
          brand: snap.brand ?? null,
          imageUrl: snap.imageUrl ?? null,
          colorLabel: snap.colorLabel ?? null,
          currency: snap.currency,
          pricePaise: listingPrice,
          mrpPaise: snap.mrpPaise ?? null,
        })
        .onConflictDoNothing({ target: [products.storeId, products.externalId] })
        .returning({ id: products.id, lastSuccessAt: products.lastSuccessAt, watcherCount: products.watcherCount });
      if (inserted) {
        found = inserted;
        created = true;
      } else {
        // A concurrent call inserted it first; wait for its lock and diff against its result.
        [found] = await lockExisting();
      }
    }
    if (!found) throw new Error("product row missing after insert");
    const row = { ...found, created };

    if (!row.created && row.lastSuccessAt && row.lastSuccessAt > snap.fetchedAt) {
      return { productId: row.id, created: false, stale: true, events: [], watcherCount: row.watcherCount };
    }

    const existing = await tx.select().from(variants).where(eq(variants.productId, row.id));
    const byKey = new Map(existing.map((v) => [v.externalId, v]));
    const seen = new Set<string>();
    const pending: PendingEvent[] = [];
    const toInsert: (typeof variants.$inferInsert)[] = [];
    const now = new Date();

    for (const v of snap.variants) {
      if (seen.has(v.externalId)) continue; // adapters should not emit duplicates; be defensive
      seen.add(v.externalId);
      const old = byKey.get(v.externalId);

      if (!old) {
        toInsert.push({
          productId: row.id,
          ...variantFields(v),
          lastInStockAt: v.inStock ? now : null,
          lastOutOfStockAt: v.inStock ? null : now,
        });
        if (!row.created) pending.push({ variantKey: v.externalId, type: "new_variant", newPricePaise: v.pricePaise });
        continue;
      }

      const update: Partial<typeof variants.$inferInsert> = { ...variantFields(v), isActive: true, updatedAt: now };
      if (!old.inStock && v.inStock) {
        update.restockCount = old.restockCount + 1;
        update.lastInStockAt = now;
        pending.push({ variantKey: v.externalId, type: "restock", oldPricePaise: old.pricePaise, newPricePaise: v.pricePaise });
      } else if (old.inStock && !v.inStock) {
        update.lastOutOfStockAt = now;
        pending.push({ variantKey: v.externalId, type: "sold_out", oldPricePaise: old.pricePaise, newPricePaise: v.pricePaise });
      } else if (v.inStock && old.pricePaise != null && v.pricePaise != null && v.pricePaise !== old.pricePaise) {
        // Price moves only matter (and are only alerted) while the size is buyable.
        pending.push({
          variantKey: v.externalId,
          type: v.pricePaise < old.pricePaise ? "price_drop" : "price_rise",
          oldPricePaise: old.pricePaise,
          newPricePaise: v.pricePaise,
        });
      }
      await tx.update(variants).set(update).where(eq(variants.id, old.id));
    }

    // Variants that vanished from the listing. Some stores hide sold-out sizes entirely, so keep
    // the row (watches point at it) and treat it as out of stock; if it reappears in stock the
    // normal path above records a restock.
    const vanished = existing.filter((v) => v.isActive && !seen.has(v.externalId));
    if (vanished.length) {
      await tx
        .update(variants)
        .set({ isActive: false, inStock: false, updatedAt: now })
        .where(inArray(variants.id, vanished.map((v) => v.id)));
      for (const v of vanished) {
        pending.push({ variantKey: v.externalId, type: "variant_removed", oldPricePaise: v.pricePaise });
        if (v.inStock) await tx.update(variants).set({ lastOutOfStockAt: now }).where(eq(variants.id, v.id));
      }
    }

    const idByKey = new Map<string, number>(existing.map((v) => [v.externalId, v.id]));
    if (toInsert.length) {
      const inserted = await tx
        .insert(variants)
        .values(toInsert)
        .returning({ id: variants.id, externalId: variants.externalId });
      for (const v of inserted) idByKey.set(v.externalId, v.id);
    }

    let events: AppliedEvent[] = [];
    if (pending.length) {
      const rows = await tx
        .insert(stockEvents)
        .values(
          pending.map((e) => ({
            productId: row.id,
            variantId: idByKey.get(e.variantKey) ?? null,
            type: e.type,
            oldPricePaise: e.oldPricePaise ?? null,
            newPricePaise: e.newPricePaise ?? null,
          })),
        )
        .returning({ id: stockEvents.id, type: stockEvents.type, variantId: stockEvents.variantId });
      events = rows;
    }

    const delay = nextCheckDelaySec({ adapter: input.adapter, watcherCount: row.watcherCount, consecutiveFailures: 0 });
    await tx
      .update(products)
      .set({
        url: snap.canonicalUrl,
        title: snap.title,
        brand: snap.brand ?? null,
        imageUrl: snap.imageUrl ?? null,
        colorLabel: snap.colorLabel ?? null,
        pricePaise: listingPrice,
        mrpPaise: snap.mrpPaise ?? null,
        status: "active",
        lastCheckedAt: now,
        lastSuccessAt: snap.fetchedAt,
        consecutiveFailures: 0,
        lastError: null,
        nextCheckAt: delay === null ? now : new Date(now.getTime() + delay * 1000),
        updatedAt: now,
      })
      .where(eq(products.id, row.id));

    return { productId: row.id, created: row.created, stale: false, events, watcherCount: row.watcherCount };
  });
}

function variantFields(v: VariantSnapshot) {
  return {
    externalId: v.externalId,
    sizeLabel: v.sizeLabel,
    colorLabel: v.colorLabel ?? null,
    optionValues: v.optionValues,
    sortOrder: v.sortOrder,
    inStock: v.inStock,
    stockQty: v.stockQty ?? null,
    pricePaise: v.pricePaise ?? null,
    mrpPaise: v.mrpPaise ?? null,
  } satisfies Partial<Variant>;
}

function minPrice(vs: VariantSnapshot[]): number | null {
  const inStock = vs.filter((v) => v.inStock && v.pricePaise != null).map((v) => v.pricePaise!);
  const any = vs.filter((v) => v.pricePaise != null).map((v) => v.pricePaise!);
  const pool = inStock.length ? inStock : any;
  return pool.length ? Math.min(...pool) : null;
}

const FAILURE_STATUS: Record<StoreFetchErrorKind, ProductStatus> = {
  not_found: "not_found",
  blocked: "blocked",
  rate_limited: "error",
  network: "error",
  parse: "error",
  unsupported: "not_found",
};

/**
 * Record a failed check and schedule the retry with exponential backoff.
 * Listings that keep returning not_found are parked for a week.
 */
export async function recordCheckFailure(
  db: Database,
  input: { productId: number; adapter: StoreAdapterId; kind: StoreFetchErrorKind; message: string },
): Promise<{ consecutiveFailures: number; status: ProductStatus; nextCheckAt: Date }> {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select({ watcherCount: products.watcherCount, failures: products.consecutiveFailures })
      .from(products)
      .where(eq(products.id, input.productId))
      .for("update");
    if (!p) throw new Error(`product ${input.productId} not found`);

    const failures = p.failures + 1;
    const status = FAILURE_STATUS[input.kind];
    const now = Date.now();
    let delaySec = nextCheckDelaySec({ adapter: input.adapter, watcherCount: p.watcherCount, consecutiveFailures: failures }) ?? 3600;
    if (input.kind === "unsupported" || (input.kind === "not_found" && failures >= NOT_FOUND_GIVE_UP_AFTER)) {
      delaySec = 7 * 24 * 3600;
    }
    const nextCheckAt = new Date(now + delaySec * 1000);

    await tx
      .update(products)
      .set({
        consecutiveFailures: failures,
        status,
        lastError: `${input.kind}: ${input.message}`.slice(0, 500),
        lastCheckedAt: new Date(now),
        nextCheckAt,
        updatedAt: new Date(now),
      })
      .where(eq(products.id, input.productId));

    return { consecutiveFailures: failures, status, nextCheckAt };
  });
}

/**
 * Recount active watches on a listing. Call inside the same transaction that creates,
 * pauses, re-arms or deletes watches. When a listing goes from 0 to >0 watchers it is
 * scheduled within a minute of its last check; at 0 it drops out of the scheduler.
 */
export async function refreshWatcherCount(db: DbOrTx, productId: number): Promise<number> {
  const rows = await db.execute<{ watcher_count: number }>(sql`
    UPDATE products p
    SET watcher_count = sub.c,
        next_check_at = CASE
          WHEN p.watcher_count = 0 AND sub.c > 0
            THEN GREATEST(now(), COALESCE(p.last_checked_at, now()) + interval '60 seconds')
          ELSE p.next_check_at
        END,
        updated_at = now()
    FROM (
      SELECT count(*)::int AS c FROM watches w
      WHERE w.product_id = ${productId} AND w.status = 'active'
    ) sub
    WHERE p.id = ${productId}
    RETURNING p.watcher_count
  `);
  return rows[0]?.watcher_count ?? 0;
}
