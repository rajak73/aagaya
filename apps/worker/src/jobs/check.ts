import {
  applySnapshot,
  eq,
  products,
  recordCheckFailure,
  stores,
  type AppliedEvent,
  type Database,
} from "@aagaya/db";
import { ALERTING_EVENT_TYPES, type CheckJobData, type Logger } from "@aagaya/shared";
import {
  StoreFetchError,
  type FetchContext,
  type ParsedProductUrl,
  type ProductSnapshot,
  type StoreFetchErrorKind,
} from "@aagaya/stores";
import type { Stats } from "../stats";

export type FetchProductFn = (parsed: ParsedProductUrl, ctx?: FetchContext) => Promise<ProductSnapshot>;

export interface CheckDeps {
  db: Database;
  fetchProduct: FetchProductFn;
  fetchContext: FetchContext;
  enqueueFanouts: (eventIds: number[]) => Promise<void>;
  log: Logger;
  stats?: Stats;
}

export type CheckOutcome =
  | { status: "ok"; events: AppliedEvent[]; stale: boolean }
  | { status: "failed"; kind: StoreFetchErrorKind; message: string }
  | { status: "skipped"; reason: string };

function asStoreFetchError(err: unknown): { kind: StoreFetchErrorKind; message: string } {
  // Duck-typed too, in case two copies of @aagaya/stores end up loaded.
  if (err instanceof StoreFetchError || (err as Error)?.name === "StoreFetchError") {
    const e = err as StoreFetchError;
    return { kind: e.kind, message: e.message };
  }
  return { kind: "network", message: (err as Error)?.message ?? String(err) };
}

/**
 * Adapter output is the trust boundary: a snapshot with no sizes would mark every size as
 * removed and turn the next good fetch into a burst of false "restock" alerts.
 */
export function snapshotProblem(snap: ProductSnapshot): string | null {
  if (!snap || typeof snap !== "object") return "adapter returned no snapshot";
  if (typeof snap.title !== "string" || !snap.title.trim()) return "snapshot has no title";
  if (!(snap.fetchedAt instanceof Date) || Number.isNaN(snap.fetchedAt.getTime())) return "snapshot has no fetchedAt";
  if (!Array.isArray(snap.variants) || snap.variants.length === 0) return "snapshot has no sizes";
  for (const v of snap.variants) {
    if (typeof v.externalId !== "string" || !v.externalId || typeof v.sizeLabel !== "string" || !v.sizeLabel) {
      return "snapshot has a size without id/label";
    }
    if (typeof v.inStock !== "boolean") return `size ${v.sizeLabel} has no stock flag`;
  }
  return null;
}

/**
 * Check one listing: fetch it once (every size, every watcher), diff it into stock_events via
 * applySnapshot, and enqueue a fanout for each alerting event. Failures are recorded with
 * backoff instead of thrown, because check jobs are never retried by BullMQ.
 */
export async function runCheck(deps: CheckDeps, data: CheckJobData): Promise<CheckOutcome> {
  const { db, log } = deps;
  const [row] = await db
    .select({
      productId: products.id,
      externalId: products.externalId,
      url: products.url,
      title: products.title,
      watcherCount: products.watcherCount,
      storeId: stores.id,
      storeSlug: stores.slug,
      storeName: stores.name,
      domain: stores.domain,
      adapter: stores.adapter,
      enabled: stores.enabled,
    })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(eq(products.id, data.productId));

  if (!row) {
    log.warn(`check skipped: listing #${data.productId} not found`);
    return { status: "skipped", reason: "listing not found" };
  }
  if (!row.enabled) {
    log.info(`check skipped: store ${row.storeSlug} is disabled`, { productId: row.productId });
    return { status: "skipped", reason: "store disabled" };
  }

  // Built from the stored row, never from user input: this is the listing we already resolved.
  const parsed: ParsedProductUrl = {
    adapter: row.adapter,
    storeSlug: row.storeSlug,
    domain: row.domain,
    externalId: row.externalId,
    canonicalUrl: row.url,
  };
  const label = `#${row.productId} ${row.storeSlug}/${row.externalId}`;

  const fail = async (kind: StoreFetchErrorKind, message: string): Promise<CheckOutcome> => {
    const r = await recordCheckFailure(db, { productId: row.productId, adapter: row.adapter, kind, message });
    deps.stats?.inc("checksFailed");
    log.warn(`check ${label} failed (${kind}): ${message}`, {
      reason: data.reason,
      failures: r.consecutiveFailures,
      status: r.status,
      nextCheckAt: r.nextCheckAt.toISOString(),
    });
    return { status: "failed", kind, message };
  };

  let snap: ProductSnapshot;
  try {
    snap = await deps.fetchProduct(parsed, deps.fetchContext);
  } catch (err) {
    const e = asStoreFetchError(err);
    return fail(e.kind, e.message);
  }

  const problem = snapshotProblem(snap);
  if (problem) return fail("parse", problem);
  if (snap.externalId !== row.externalId) {
    // e.g. a renamed Shopify handle, or an AJIO listing first stored under a size-level code (the
    // adapter now reports the colour-level code). Keep the snapshot on our row so watches stay
    // attached; variant ids (what watches point at) are unaffected. Expected on every check of such
    // a listing, hence debug.
    log.debug(`check ${label}: adapter returned listing id ${snap.externalId}; keeping ${row.externalId}`);
    snap = { ...snap, externalId: row.externalId };
  }

  let applied: Awaited<ReturnType<typeof applySnapshot>>;
  try {
    applied = await applySnapshot(db, { storeId: row.storeId, adapter: row.adapter, snapshot: snap });
  } catch (err) {
    // Bad adapter data (e.g. a constraint violation) backs off like a parse failure. If the
    // database itself is down, recording fails too and the job errors; the lease retries it.
    log.error(`check ${label}: applySnapshot failed`, { err });
    return fail("parse", `could not apply snapshot: ${(err as Error).message}`);
  }

  deps.stats?.inc("checksOk");
  const alerting = applied.events.filter((e) => ALERTING_EVENT_TYPES.includes(e.type));
  if (alerting.length) {
    deps.stats?.inc("alerts", alerting.length);
    try {
      await deps.enqueueFanouts(alerting.map((e) => e.id));
    } catch (err) {
      // Events are committed; the recovery sweep re-enqueues their fanouts within a minute.
      log.error(`check ${label}: could not enqueue fanouts`, { err, eventIds: alerting.map((e) => e.id) });
    }
  }
  if (applied.events.length) {
    const summary = applied.events.map((e) => e.type).join(", ");
    log.info(`check ${label} "${snap.title}": ${summary}`, { reason: data.reason, watchers: applied.watcherCount });
  } else {
    log.debug(`check ${label}: no change`, { reason: data.reason, stale: applied.stale });
  }
  return { status: "ok", events: applied.events, stale: applied.stale };
}
