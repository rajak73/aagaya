import { randomBytes } from "node:crypto";
import {
  extractUrls,
  fetchProduct,
  KNOWN_STORES,
  resolveProductUrl,
  StoreFetchError,
  type FetchContext,
  type ParsedProductUrl,
  type StoreFetchErrorKind,
} from "@aagaya/stores";
import {
  and,
  applySnapshot,
  ensureStore,
  eq,
  getDb,
  products,
  stores,
  type Database,
  type Product,
  type Store,
  type StoreInput,
} from "@aagaya/db";
import { createLogger, getEnv, PRODUCT_FRESHNESS_SEC } from "@aagaya/shared";
import type { ApiErrorCode, ProductDTO } from "@/lib/contracts";
import { AppError } from "./errors";
import { loadProductDTO } from "./products";
import { enqueueFanouts } from "./queues";
import { getRedis, redisKey } from "./redis";

const log = createLogger("web:resolve");

const FETCH_TIMEOUT_MS = 15_000;
/** Longer than a fetch can take, so the lock only expires on its own if the holder died. */
const LOCK_TTL_MS = 30_000;
const LOCK_POLL_MS = 100;
/** A failed fetch is remembered briefly so a burst of retries doesn't hammer the store. */
const FAILURE_TTL_MS = 20_000;

const ERROR_FOR_KIND: Record<StoreFetchErrorKind, ApiErrorCode> = {
  not_found: "PRODUCT_NOT_FOUND",
  blocked: "STORE_BLOCKED",
  rate_limited: "STORE_BLOCKED",
  network: "UPSTREAM_ERROR",
  parse: "UPSTREAM_ERROR",
  unsupported: "UNSUPPORTED_STORE",
};

const FALLBACK_CODES = new Set<ApiErrorCode>(["PRODUCT_NOT_FOUND", "STORE_BLOCKED", "UPSTREAM_ERROR"]);

const RELEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0`;

/** Finds the link in pasted text and expands share short-links (the only network I/O before the fetch). */
async function parseInput(input: string, ctx: FetchContext): Promise<ParsedProductUrl | null> {
  try {
    return await resolveProductUrl(input, ctx);
  } catch (err) {
    if (err instanceof StoreFetchError) throw toAppError(err);
    throw err;
  }
}

function toAppError(err: StoreFetchError): AppError {
  return new AppError(ERROR_FOR_KIND[err.kind], undefined, { cause: err });
}

/** "shop.crepdogcrew.com" -> "Crepdogcrew", "veg-nonveg.com" -> "Veg Nonveg". */
export function storeNameFromDomain(domain: string): string {
  const labels = domain.replace(/:\d+$/, "").split(".").filter(Boolean);
  const meaningful = labels.filter((l) => !["www", "shop", "store", "in", "com", "co", "net", "org", "myshopify"].includes(l));
  const base = meaningful[0] ?? labels[0] ?? domain;
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function storeInputFor(parsed: ParsedProductUrl): StoreInput {
  const known = KNOWN_STORES.find((s) => s.slug === parsed.storeSlug);
  if (known) {
    return {
      slug: known.slug,
      name: known.name,
      adapter: known.adapter,
      domain: known.domain,
      logoUrl: known.logoUrl ?? null,
      accentColor: known.accentColor ?? null,
    };
  }
  return { slug: parsed.storeSlug, name: storeNameFromDomain(parsed.domain), adapter: parsed.adapter, domain: parsed.domain };
}

async function storeFor(db: Database, parsed: ParsedProductUrl): Promise<Store> {
  // A store row may predate its slug (e.g. seeded under another slug for the same domain).
  const [byDomain] = await db.select().from(stores).where(eq(stores.domain, parsed.domain));
  const store = byDomain && byDomain.adapter === parsed.adapter ? byDomain : await ensureStore(db, storeInputFor(parsed));
  if (!store.enabled) throw new AppError("UNSUPPORTED_STORE", `We've paused support for ${store.name}`);
  return store;
}

async function findListing(db: Database, storeId: number, externalId: string): Promise<Product | null> {
  const [row] = await db
    .select()
    .from(products)
    .where(and(eq(products.storeId, storeId), eq(products.externalId, externalId)));
  return row ?? null;
}

const isFresh = (p: Product | null): p is Product =>
  !!p?.lastSuccessAt && Date.now() - p.lastSuccessAt.getTime() < PRODUCT_FRESHNESS_SEC * 1000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ResolverDeps {
  db: Database;
  fetchCtx?: () => FetchContext;
}

/**
 * Builds a resolver with its own in-process single-flight map. Production uses one per process
 * (`resolveProduct`); tests build several to simulate several processes sharing Redis.
 */
export function createResolver(deps: ResolverDeps) {
  const inflight = new Map<string, Promise<number>>();
  const fetchCtx =
    deps.fetchCtx ??
    (() => {
      const env = getEnv();
      return { demoStoreBaseUrl: env.DEMO_STORE_BASE_URL, proxyUrl: env.FETCH_PROXY_URL };
    });

  /** Fetch + apply exactly once across every process: the Redis lock holder fetches, others wait and re-read. */
  async function fetchOnce(parsed: ParsedProductUrl, store: Store): Promise<number> {
    const { db } = deps;
    const redis = getRedis();
    const lockKey = redisKey("resolve-lock", store.id, parsed.externalId);
    const failKey = redisKey("resolve-fail", store.id, parsed.externalId);
    const deadline = Date.now() + LOCK_TTL_MS + 5_000;

    const recentFailure = async () => {
      const raw = await redis.get(failKey);
      if (!raw) return null;
      const f = JSON.parse(raw) as { code: ApiErrorCode; message: string };
      return new AppError(f.code, f.message);
    };

    for (;;) {
      const failure = await recentFailure();
      if (failure) throw failure;

      const token = randomBytes(16).toString("hex");
      if (await redis.set(lockKey, token, "PX", LOCK_TTL_MS, "NX")) {
        try {
          // Someone may have finished between our freshness check and taking the lock.
          const current = await findListing(db, store.id, parsed.externalId);
          if (isFresh(current)) return current.id;

          let snapshot;
          try {
            snapshot = await fetchProduct(parsed, { ...fetchCtx(), timeoutMs: FETCH_TIMEOUT_MS });
          } catch (err) {
            if (!(err instanceof StoreFetchError)) throw err;
            const appErr = toAppError(err);
            log.info("resolve fetch failed", { store: store.slug, externalId: parsed.externalId, kind: err.kind, message: err.message });
            await redis.set(failKey, JSON.stringify({ code: appErr.code, message: appErr.message }), "PX", FAILURE_TTL_MS);
            throw appErr;
          }

          const applied = await applySnapshot(db, { storeId: store.id, adapter: store.adapter, snapshot });
          // A resolve can observe a restock on a listing others already watch.
          await enqueueFanouts(applied.events).catch((err) =>
            log.error("fanout enqueue failed", { productId: applied.productId, events: applied.events.map((e) => e.id), err }),
          );
          return applied.productId;
        } finally {
          await redis.eval(RELEASE_SCRIPT, 1, lockKey, token).catch(() => {});
        }
      }

      // Another process is fetching this listing: wait for it, then read what it wrote.
      while ((await redis.exists(lockKey)) && Date.now() < deadline) await sleep(LOCK_POLL_MS);
      const after = await findListing(db, store.id, parsed.externalId);
      if (isFresh(after)) return after.id;
      if (Date.now() >= deadline) throw new AppError("UPSTREAM_ERROR", "Timed out waiting for the store, try again");
      // Holder died or failed: loop to pick up its recorded failure, or take the lock ourselves.
    }
  }

  /** POST /api/products/resolve: pasted text -> ProductDTO, fetching the store at most once. */
  return async function resolve(input: string): Promise<ProductDTO> {
    const { db } = deps;
    const parsed = await parseInput(input, fetchCtx());
    if (!parsed) throw new AppError(extractUrls(input).length ? "UNSUPPORTED_STORE" : "INVALID_URL");

    const store = await storeFor(db, parsed);
    const existing = await findListing(db, store.id, parsed.externalId);

    let productId: number;
    if (isFresh(existing)) {
      productId = existing.id;
    } else {
      const key = `${store.id}:${parsed.externalId}`;
      let pending = inflight.get(key);
      if (!pending) {
        pending = fetchOnce(parsed, store).finally(() => inflight.delete(key));
        inflight.set(key, pending);
      }
      try {
        productId = await pending;
      } catch (err) {
        // The store failed us, but an older snapshot beats an error page.
        if (err instanceof AppError && FALLBACK_CODES.has(err.code)) {
          const stale = existing ?? (await findListing(db, store.id, parsed.externalId));
          if (stale?.lastSuccessAt) productId = stale.id;
          else throw err;
        } else throw err;
      }
    }

    const dto = await loadProductDTO(db, productId, "product_page");
    if (!dto) throw new AppError("INTERNAL", "Product disappeared while resolving");
    return dto;
  };
}

// Module scope, not globalThis: a dev hot reload should pick up new code; the Redis lock still
// dedupes against any request in flight in the old module instance.
let processResolver: ReturnType<typeof createResolver> | undefined;

/** The process-wide resolver (one single-flight map per process). */
export function resolveProduct(input: string): Promise<ProductDTO> {
  processResolver ??= createResolver({ db: getDb() });
  return processResolver(input);
}
