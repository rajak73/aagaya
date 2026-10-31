import { randomBytes } from "node:crypto";
import {
  extractUrls,
  fetchProduct,
  parseProductUrl,
  resolveProductUrl,
  StoreFetchError,
  type FetchContext,
  type KnownStore,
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
import {
  catalogStoreFor,
  catalogStoreNameForUrl,
  DEMO_STORE_NAME,
  demandDomain,
  isCatalogListing,
  isGenericShortlink,
} from "./catalog";
import { AppError } from "./errors";
import { loadProductDTO } from "./products";
import { enqueueFanouts } from "./queues";
import { getRedis, redisKey } from "./redis";
import { recordStoreDemand } from "./store-demand";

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

function storeInputFor(known: KnownStore): StoreInput {
  return {
    slug: known.slug,
    name: known.name,
    adapter: known.adapter,
    domain: known.domain,
    logoUrl: known.logoUrl ?? null,
    accentColor: known.accentColor ?? null,
  };
}

/** Store row for a catalog listing (callers check isCatalogListing first). */
async function storeFor(db: Database, parsed: ParsedProductUrl): Promise<Store> {
  let store: Store;
  if (parsed.adapter === "demo") {
    // Ours: one row (slug "demo") whatever host DEMO_STORE_BASE_URL currently has.
    const [row] = await db.select().from(stores).where(eq(stores.slug, "demo"));
    store =
      row ??
      (await ensureStore(db, {
        slug: "demo",
        name: "AaGaya Demo Store",
        adapter: "demo",
        domain: parsed.domain,
        logoUrl: "/demo/logo.svg",
        accentColor: "#c6ff3d",
      }));
  } else {
    const known = catalogStoreFor(parsed);
    if (!known) throw new AppError("UNSUPPORTED_STORE");
    // A store row may predate its slug (e.g. seeded under another slug for the same domain).
    const [byDomain] = await db.select().from(stores).where(eq(stores.domain, known.domain));
    store = byDomain && byDomain.adapter === known.adapter ? byDomain : await ensureStore(db, storeInputFor(known));
  }
  if (!store.enabled) throw new AppError("UNSUPPORTED_STORE", `We've paused support for ${store.name}`);
  return store;
}

/**
 * Pasted text that isn't a catalog listing: a catalog store page that isn't a product is
 * INVALID_URL with a pointer to what to copy instead; another store is UNSUPPORTED_STORE and
 * counts as demand for it.
 */
async function rejectUnsupported(input: string, parsed: ParsedProductUrl | null, visitor: string | undefined): Promise<never> {
  if (parsed) {
    const domain = demandDomain(parsed.domain);
    if (domain) await recordStoreDemand(domain, visitor);
    throw new AppError("UNSUPPORTED_STORE");
  }
  const urls = extractUrls(input);
  if (!urls.length) throw new AppError("INVALID_URL");
  for (const url of urls) {
    const store = catalogStoreNameForUrl(url);
    if (store) {
      const article = /^[aeiou]/i.test(store) ? "an" : "a";
      throw new AppError("INVALID_URL", `That's ${article} ${store} page, not a product — open the product and copy its link`);
    }
  }
  const candidate = urls.find((u) => !isGenericShortlink(u));
  if (!candidate) throw new AppError("INVALID_URL", "That short link doesn't lead to a product page we can read — open it and copy the product link instead");
  const domain = demandDomain(candidate.hostname);
  if (domain) await recordStoreDemand(domain, visitor);
  throw new AppError("UNSUPPORTED_STORE");
}

const NOT_A_DEMO_PRODUCT = "That's an AaGaya Demo Store page, not a product — open the product and copy its link";
const UNSUPPORTED_WHILE_WAITLIST =
  "We don't support that store yet. Join the waitlist and tell us — the most-requested stores get added first";

/**
 * Waitlist mode, non-admin: only demo-store listings get through. Decided from the pasted text
 * alone (no short-link expansion, no fetch). Text without a link stays INVALID_URL and a demo page
 * that isn't a product gets the usual pointer; any other store is WAITLIST_ONLY (unsupported ones
 * still count as demand).
 */
async function assertDemoListing(input: string, ctx: FetchContext, visitor: string | undefined): Promise<void> {
  const parsed = parseProductUrl(input, ctx);
  if (parsed?.adapter === "demo") return;
  if (parsed) {
    if (catalogStoreFor(parsed)) throw new AppError("WAITLIST_ONLY");
    const domain = demandDomain(parsed.domain);
    if (domain) await recordStoreDemand(domain, visitor);
    throw new AppError("WAITLIST_ONLY", UNSUPPORTED_WHILE_WAITLIST);
  }
  const urls = extractUrls(input);
  if (!urls.length) throw new AppError("INVALID_URL");
  if (urls.some((u) => catalogStoreNameForUrl(u) === DEMO_STORE_NAME)) throw new AppError("INVALID_URL", NOT_A_DEMO_PRODUCT);
  const unsupported = urls.find((u) => !catalogStoreNameForUrl(u) && !isGenericShortlink(u));
  if (unsupported) {
    const domain = demandDomain(unsupported.hostname);
    if (domain) await recordStoreDemand(domain, visitor);
    throw new AppError("WAITLIST_ONLY", UNSUPPORTED_WHILE_WAITLIST);
  }
  throw new AppError("WAITLIST_ONLY");
}

async function findListing(db: Database, storeId: number, externalId: string): Promise<Product | null> {
  const [row] = await db
    .select()
    .from(products)
    .where(and(eq(products.storeId, storeId), eq(products.externalId, externalId)));
  return row ?? null;
}

/**
 * Some links name a listing by a different id than the one its snapshot carries (an AJIO
 * size-level code resolves to the colour-level listing), so the snapshot's id is remembered for
 * the link's id and lookups follow it.
 */
const ALIAS_TTL_SEC = 30 * 86_400;
const aliasKey = (storeId: number, externalId: string) => redisKey("listing-alias", storeId, externalId);

async function lookupListing(db: Database, storeId: number, externalId: string): Promise<Product | null> {
  const direct = await findListing(db, storeId, externalId);
  if (direct) return direct;
  const alias = await getRedis()
    .get(aliasKey(storeId, externalId))
    .catch(() => null);
  return alias && alias !== externalId ? findListing(db, storeId, alias) : null;
}

const isFresh = (p: Product | null): p is Product =>
  !!p?.lastSuccessAt && Date.now() - p.lastSuccessAt.getTime() < PRODUCT_FRESHNESS_SEC * 1000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ResolveOptions {
  visitor?: string;
  demoOnly?: boolean;
}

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
          const current = await lookupListing(db, store.id, parsed.externalId);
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
          if (snapshot.externalId !== parsed.externalId) {
            await redis
              .set(aliasKey(store.id, parsed.externalId), snapshot.externalId, "EX", ALIAS_TTL_SEC)
              .catch((err) => log.warn("could not record listing alias", { store: store.slug, err }));
          }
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
      const after = await lookupListing(db, store.id, parsed.externalId);
      if (isFresh(after)) return after.id;
      if (Date.now() >= deadline) throw new AppError("UPSTREAM_ERROR", "Timed out waiting for the store, try again");
      // Holder died or failed: loop to pick up its recorded failure, or take the lock ourselves.
    }
  }

  /**
   * POST /api/products/resolve: pasted text -> ProductDTO, fetching the store at most once.
   * `visitor` (the client's rate-limit key) dedupes unsupported-store demand. `demoOnly` (waitlist
   * mode, non-admin) refuses every store but the demo with WAITLIST_ONLY before any network I/O.
   */
  return async function resolve(input: string, opts: ResolveOptions = {}): Promise<ProductDTO> {
    const { db } = deps;
    if (opts.demoOnly) await assertDemoListing(input, fetchCtx(), opts.visitor);
    const parsed = await parseInput(input, fetchCtx());
    if (opts.demoOnly && parsed?.adapter !== "demo") throw new AppError("WAITLIST_ONLY");
    if (!parsed || !isCatalogListing(parsed)) return rejectUnsupported(input, parsed, opts.visitor);

    const store = await storeFor(db, parsed);
    const existing = await lookupListing(db, store.id, parsed.externalId);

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
          const stale = existing ?? (await lookupListing(db, store.id, parsed.externalId));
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
export function resolveProduct(input: string, opts: ResolveOptions = {}): Promise<ProductDTO> {
  processResolver ??= createResolver({ db: getDb() });
  return processResolver(input, opts);
}
