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
import { products, stockEvents, variants, watches, type Variant } from "./schema";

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
    const snapIds = new Set(snap.variants.map((v) => v.externalId));
    // A merchant may delete and re-create a size (new variant id, same size/colour). Re-key the old
    // row instead of orphaning its watches; its stock transition is then diffed as usual.
    const orphans = new Map<string, Variant>();
    for (const v of existing) if (!snapIds.has(v.externalId)) orphans.set(optionKey(v.sizeLabel, v.colorLabel), v);
    const matched = new Set<number>();
    const reKeyed = new Map<string, number>(); // new external id -> existing variant id
    const seen = new Set<string>();
    const pending: PendingEvent[] = [];
    const toInsert: (typeof variants.$inferInsert)[] = [];
    const now = new Date();

    for (const v of snap.variants) {
      if (seen.has(v.externalId)) continue; // adapters should not emit duplicates; be defensive
      seen.add(v.externalId);
      let old = byKey.get(v.externalId);
      if (!old) {
        const key = optionKey(v.sizeLabel, v.colorLabel ?? null);
        old = orphans.get(key);
        orphans.delete(key);
        if (old) reKeyed.set(v.externalId, old.id);
      }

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
      matched.add(old.id);

      const update: Partial<typeof variants.$inferInsert> = { ...variantFields(v), isActive: true, updatedAt: now };
      let transition = true;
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
      } else {
        transition = false;
      }
      // Most polls change nothing; skipping no-op writes keeps the listing lock short and the table lean.
      if (transition || old.externalId !== v.externalId || !old.isActive || fieldsChanged(old, v)) {
        await tx.update(variants).set(update).where(eq(variants.id, old.id));
      }
    }

    // Variants that vanished from the listing. Some stores hide sold-out sizes entirely, so keep
    // the row (watches point at it) and treat it as out of stock; if it reappears in stock the
    // normal path above records a restock.
    const vanished = existing.filter((v) => v.isActive && !matched.has(v.id));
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

    // Alerted watches whose size isn't buyable for them any more (sold out, gone, or back above their
    // target) wait for the next restock again. Both states keep the listing polled: watcher_count stays.
    await tx.execute(sql`
      UPDATE watches w SET status = 'active', updated_at = now()
      FROM variants v
      WHERE w.product_id = ${row.id} AND w.status = 'notified' AND v.id = w.variant_id
        AND (NOT v.in_stock OR NOT v.is_active OR w.max_price_paise < coalesce(v.price_paise, ${listingPrice}::int))
    `);

    const idByKey = new Map<string, number>([...existing.map((v) => [v.externalId, v.id] as const), ...reKeyed]);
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
        consecutiveNotFound: 0,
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

const optionKey = (size: string, color: string | null) => `${size}\u0000${color ?? ""}`;

function fieldsChanged(old: Variant, v: VariantSnapshot): boolean {
  return (
    old.sizeLabel !== v.sizeLabel ||
    old.colorLabel !== (v.colorLabel ?? null) ||
    old.sortOrder !== v.sortOrder ||
    old.stockQty !== (v.stockQty ?? null) ||
    old.pricePaise !== (v.pricePaise ?? null) ||
    old.mrpPaise !== (v.mrpPaise ?? null) ||
    JSON.stringify(old.optionValues) !== JSON.stringify(v.optionValues)
  );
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
 * Record a failed check and schedule the retry with exponential backoff (capped at an hour).
 * A listing is parked for a week only when it is clearly gone: NOT_FOUND_GIVE_UP_AFTER not_found
 * results in a row, or "unsupported" on a listing that has never been fetched successfully. Once a
 * listing has worked, "unsupported" (e.g. an HTML maintenance page) is just a transient parse error.
 */
export async function recordCheckFailure(
  db: Database,
  input: { productId: number; adapter: StoreAdapterId; kind: StoreFetchErrorKind; message: string },
): Promise<{ consecutiveFailures: number; status: ProductStatus; nextCheckAt: Date }> {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select({
        watcherCount: products.watcherCount,
        failures: products.consecutiveFailures,
        notFound: products.consecutiveNotFound,
        lastSuccessAt: products.lastSuccessAt,
      })
      .from(products)
      .where(eq(products.id, input.productId))
      .for("update");
    if (!p) throw new Error(`product ${input.productId} not found`);

    const kind: StoreFetchErrorKind = input.kind === "unsupported" && p.lastSuccessAt ? "parse" : input.kind;
    const failures = p.failures + 1;
    const notFound = kind === "not_found" ? p.notFound + 1 : 0;
    const status = FAILURE_STATUS[kind];
    const now = Date.now();
    let delaySec = nextCheckDelaySec({ adapter: input.adapter, watcherCount: p.watcherCount, consecutiveFailures: failures }) ?? 3600;
    if (kind === "unsupported" || notFound >= NOT_FOUND_GIVE_UP_AFTER) delaySec = 7 * 24 * 3600;
    const nextCheckAt = new Date(now + delaySec * 1000);

    await tx
      .update(products)
      .set({
        consecutiveFailures: failures,
        consecutiveNotFound: notFound,
        status,
        lastError: `${kind}: ${input.message}`.slice(0, 500),
        lastCheckedAt: new Date(now),
        nextCheckAt,
        updatedAt: new Date(now),
      })
      .where(eq(products.id, input.productId));

    return { consecutiveFailures: failures, status, nextCheckAt };
  });
}

/**
 * Recount the watches that keep a listing polled: active ones, and notified ones waiting to re-arm.
 * Call inside the same transaction that creates, pauses, re-arms or deletes watches. When a listing
 * goes from 0 to >0 watchers it is scheduled within a minute of its last check; at 0 it drops out of
 * the scheduler.
 *
 * The listing row is locked *before* counting, in its own statement: under READ COMMITTED a single
 * UPDATE … FROM (SELECT count…) would take its snapshot before waiting for the lock and could write
 * a stale count after a concurrent writer commits. Lock order everywhere: products row first, then
 * its variants/watches.
 */
export async function refreshWatcherCount(db: DbOrTx, productId: number): Promise<number> {
  // On a transaction this is a savepoint, so the lock lives until the caller commits.
  return db.transaction(async (tx) => {
    const locked = await tx.select({ id: products.id }).from(products).where(eq(products.id, productId)).for("update");
    if (!locked.length) return 0;
    const rows = await tx.execute<{ watcher_count: number }>(sql`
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
        WHERE w.product_id = ${productId} AND w.status IN ('active', 'notified')
      ) sub
      WHERE p.id = ${productId}
      RETURNING p.watcher_count
    `);
    return rows[0]?.watcher_count ?? 0;
  });
}

/**
 * Safety net run periodically by the worker: fix any listing whose watcher_count disagrees with
 * its watches (each fix goes through refreshWatcherCount's locking). Returns the ids fixed.
 */
export async function reconcileWatcherCounts(db: Database, limit = 500): Promise<number[]> {
  const drifted = await db.execute<{ id: number }>(sql`
    SELECT p.id FROM products p
    LEFT JOIN (
      SELECT product_id, count(*)::int AS n FROM ${watches} WHERE status IN ('active', 'notified') GROUP BY product_id
    ) c ON c.product_id = p.id
    WHERE p.watcher_count <> COALESCE(c.n, 0)
    LIMIT ${limit}
  `);
  const fixed: number[] = [];
  for (const { id } of drifted) {
    await refreshWatcherCount(db, Number(id));
    fixed.push(Number(id));
  }
  return fixed;
}
