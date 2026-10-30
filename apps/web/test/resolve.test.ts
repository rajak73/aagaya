import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, products, stores } from "@aagaya/db";
import { jobIds, PRODUCT_FRESHNESS_SEC, QUEUES } from "@aagaya/shared";
import { StoreFetchError, type ParsedProductUrl, type ProductSnapshot } from "@aagaya/stores";
import { getAdminStats } from "@/server/admin";
import { AppError } from "@/server/errors";
import { getQueue } from "@/server/queues";
import { getRedis, redisKey } from "@/server/redis";
import { DEMAND_MAX_DOMAINS } from "@/server/store-demand";
import { createResolver, storeNameFromDomain } from "@/server/resolve";
import { db, makeStore, resetState, snapshot } from "./helpers";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), resolve: vi.fn() }));

vi.mock("@aagaya/stores", async () => {
  const actual = await vi.importActual<typeof import("@aagaya/stores")>("@aagaya/stores");
  return {
    ...actual,
    KNOWN_STORES: [{ slug: "myntra", name: "Myntra", adapter: "myntra", domain: "myntra.com", accentColor: "#ff3f6c" }],
    resolveProductUrl: mocks.resolve,
    fetchProduct: mocks.fetch,
  };
});

const parsed = (externalId = "1001", over: Partial<ParsedProductUrl> = {}): ParsedProductUrl => ({
  adapter: "myntra",
  storeSlug: "myntra",
  domain: "myntra.com",
  externalId,
  canonicalUrl: `https://www.myntra.com/${externalId}`,
  ...over,
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch mock that resolves after `ms`, so concurrent callers really overlap. */
function slowFetch(snap: () => ProductSnapshot, ms = 150) {
  mocks.fetch.mockImplementation(async () => {
    await sleep(ms);
    return snap();
  });
}

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof AppError ? e.code : String(e);
  }
}

beforeEach(async () => {
  await resetState();
  mocks.fetch.mockReset();
  mocks.resolve.mockReset();
  mocks.resolve.mockImplementation(async (input: string) => {
    const m = /myntra\.com\/(\d+)/.exec(input);
    return m ? parsed(m[1]) : null;
  });
});

const demand = async () => (await getAdminStats(db())).requestedStores;

describe("resolve: catalog stores only", () => {
  it("INVALID_URL when there is no link; other stores are UNSUPPORTED_STORE and recorded as demand", async () => {
    const resolve = createResolver({ db: db() });
    expect(await codeOf(resolve("these shoes are lit"))).toBe("INVALID_URL");
    expect(await codeOf(resolve("check https://www.amazon.in/dp/B0123"))).toBe("UNSUPPORTED_STORE");
    expect(await codeOf(resolve("amazon.in/dp/B0999"))).toBe("UNSUPPORTED_STORE");
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(await db().select().from(stores)).toHaveLength(0);
    expect(await demand()).toEqual([{ domain: "amazon.in", requests: 2, lastRequestedAt: expect.any(String) }]);
  });

  it("a parseable listing on a non-catalog shop is refused before any store row or fetch", async () => {
    mocks.resolve.mockImplementation(async () =>
      parsed("cool-kicks", { adapter: "shopify", storeSlug: "kicksbazaar-com", domain: "kicksbazaar.com" }),
    );
    const resolve = createResolver({ db: db() });
    for (let i = 0; i < 3; i++) {
      expect(await codeOf(resolve("https://kicksbazaar.com/products/cool-kicks", { visitor: "1.1.1.1" }))).toBe("UNSUPPORTED_STORE");
    }
    expect(await codeOf(resolve("https://kicksbazaar.com/products/cool-kicks", { visitor: "2.2.2.2" }))).toBe("UNSUPPORTED_STORE");
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(await db().select().from(stores)).toHaveLength(0);
    expect(await db().select().from(products)).toHaveLength(0);
    // one visitor pasting it again and again counts once (per hour)
    const [row] = await demand();
    expect(row).toMatchObject({ domain: "kicksbazaar.com", requests: 2 });
    expect(Date.now() - new Date(row!.lastRequestedAt).getTime()).toBeLessThan(5_000);
  });

  it("a catalog store page that isn't a product is INVALID_URL with a pointer, not 'unsupported'", async () => {
    const resolve = createResolver({ db: db() });
    const err = await resolve("https://www.myntra.com/men-shoes?f=Brand%3APuma").catch((e: AppError) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("INVALID_URL");
    expect((err as AppError).message).toBe("That's a Myntra page, not a product — open the product and copy its link");
    const share = await resolve("https://myntr.it/abc123").catch((e: AppError) => e);
    expect((share as AppError).message).toMatch(/Myntra page/);
    const demo = await resolve("http://demo.test/demo-store").catch((e: AppError) => e);
    expect((demo as AppError).message).toBe("That's an AaGaya Demo Store page, not a product — open the product and copy its link");
    expect(await demand()).toEqual([]);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("generic short links, IPs and internal hosts aren't recorded as demand", async () => {
    const resolve = createResolver({ db: db() });
    expect(await codeOf(resolve("https://bit.ly/3xYz"))).toBe("INVALID_URL");
    expect(await codeOf(resolve("http://10.0.0.1/products/x"))).toBe("UNSUPPORTED_STORE");
    expect(await codeOf(resolve("http://intranet.corp/x"))).toBe("UNSUPPORTED_STORE");
    expect(await demand()).toEqual([]);
  });

  it("demand is bounded: past 200 domains the least-requested one is dropped", async () => {
    const resolve = createResolver({ db: db() });
    await resolve("https://popular-shop.in/x").catch(() => {});
    await resolve("https://popular-shop.in/y").catch(() => {});
    for (let i = 0; i < DEMAND_MAX_DOMAINS + 5; i++) await resolve(`https://shop${i}.in/x`).catch(() => {});
    const redis = getRedis();
    expect(await redis.zcard(redisKey("store-demand", "count"))).toBe(DEMAND_MAX_DOMAINS);
    expect(await redis.zcard(redisKey("store-demand", "last"))).toBe(DEMAND_MAX_DOMAINS);
    const top = await demand();
    expect(top[0]).toMatchObject({ domain: "popular-shop.in", requests: 2 });
    expect(top).toHaveLength(50);
    // the newest domain is kept; the oldest single-request ones went first
    expect(await redis.zscore(redisKey("store-demand", "count"), `shop${DEMAND_MAX_DOMAINS + 4}.in`)).toBe("1");
    expect(await redis.zscore(redisKey("store-demand", "count"), "shop0.in")).toBeNull();
  });

  it("follows the snapshot's listing id (AJIO size-level code -> colour-level listing)", async () => {
    mocks.resolve.mockImplementation(async () => parsed("4600123456001"));
    mocks.fetch.mockImplementation(async () => snapshot("4600123456", { M: false }));
    const resolve = createResolver({ db: db() });
    const first = await resolve("https://www.myntra.com/4600123456001");
    const again = await createResolver({ db: db() })("https://www.myntra.com/4600123456001");
    expect(again.id).toBe(first.id);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const rows = await db().select().from(products);
    expect(rows.map((r) => r.externalId)).toEqual(["4600123456"]);
  });
});

describe("resolve: input handling", () => {
  it("creates the store from KNOWN_STORES metadata and returns a full ProductDTO", async () => {
    slowFetch(() => snapshot("1001", { "UK 8": false, "UK 7": true, "UK 9": false }, { url: "https://www.myntra.com/1001" }), 0);
    const resolve = createResolver({ db: db() });
    const p = await resolve("Look at this https://www.myntra.com/1001?utm_source=x");

    const [store] = await db().select().from(stores).where(eq(stores.slug, "myntra"));
    expect(store).toMatchObject({ name: "Myntra", adapter: "myntra", domain: "myntra.com", accentColor: "#ff3f6c" });
    expect(p).toMatchObject({
      title: "Product 1001",
      url: "https://www.myntra.com/1001",
      buyUrl: `http://app.test/r/p/${p.id}?s=product_page`,
      status: "active",
      watcherCount: 0,
      store: { slug: "myntra", name: "Myntra", adapter: "myntra", domain: "myntra.com", logoUrl: null, accentColor: "#ff3f6c" },
    });
    expect(typeof p.lastCheckedAt).toBe("string");
    // store order (sortOrder from the snapshot), not alphabetical
    expect(p.variants.map((v) => v.sizeLabel)).toEqual(["UK 8", "UK 7", "UK 9"]);
    expect(p.variants[1]).toMatchObject({ inStock: true, isActive: true, watcherCount: 0, restockCount: 0, stockQty: 3 });
    expect(Object.keys(p.variants[0]!).sort()).toEqual(
      [
        "id", "sizeLabel", "colorLabel", "inStock", "isActive", "stockQty", "pricePaise", "mrpPaise",
        "restockCount", "lastInStockAt", "lastOutOfStockAt", "watcherCount",
      ].sort(),
    );
  });

  it("names unknown Shopify stores after their domain", () => {
    expect(storeNameFromDomain("crepdogcrew.com")).toBe("Crepdogcrew");
    expect(storeNameFromDomain("shop.veg-nonveg.co.in")).toBe("Veg Nonveg");
    expect(storeNameFromDomain("www.superkicks.in")).toBe("Superkicks");
  });
});

describe("resolve: dedupe (one listing = one fetch)", () => {
  it("returns a fresh listing with zero network calls", async () => {
    slowFetch(() => snapshot("1001", { M: false }), 0);
    const resolve = createResolver({ db: db() });
    const first = await resolve("https://www.myntra.com/1001");
    expect(mocks.fetch).toHaveBeenCalledTimes(1);

    const again = await createResolver({ db: db() })("https://myntra.com/1001");
    expect(again.id).toBe(first.id);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("N concurrent resolves of one listing in one process -> exactly one fetch", async () => {
    slowFetch(() => snapshot("1001", { S: false, M: true }));
    const resolve = createResolver({ db: db() });
    const results = await Promise.all(Array.from({ length: 10 }, () => resolve("https://www.myntra.com/1001")));
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(await db().select().from(products)).toHaveLength(1);
  });

  it("concurrent resolves across processes (shared Redis lock) -> exactly one fetch", async () => {
    slowFetch(() => snapshot("1001", { S: false, M: true }), 300);
    const processes = [createResolver({ db: db() }), createResolver({ db: db() }), createResolver({ db: db() })];
    const results = await Promise.all(
      processes.flatMap((resolve) => Array.from({ length: 4 }, () => resolve("https://www.myntra.com/1001"))),
    );
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
  });

  it("different listings are fetched independently", async () => {
    mocks.fetch.mockImplementation(async (p: ParsedProductUrl) => snapshot(p.externalId, { M: false }));
    const resolve = createResolver({ db: db() });
    await Promise.all([resolve("https://www.myntra.com/1"), resolve("https://www.myntra.com/2")]);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });
});

async function makeStale(externalId: string) {
  const old = new Date(Date.now() - (PRODUCT_FRESHNESS_SEC + 60) * 1000);
  await db().update(products).set({ lastSuccessAt: old }).where(eq(products.externalId, externalId));
}

describe("resolve: stale data and failures", () => {
  it("refetches a stale listing and enqueues fanout for a restock it observes", async () => {
    let inStock = false;
    mocks.fetch.mockImplementation(async () => snapshot("1001", { M: inStock }));
    const resolve = createResolver({ db: db() });
    const first = await resolve("https://www.myntra.com/1001");
    expect(first.variants[0]!.inStock).toBe(false);

    await makeStale("1001");
    inStock = true;
    const second = await resolve("https://www.myntra.com/1001");
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(second.variants[0]).toMatchObject({ inStock: true, restockCount: 1 });

    const events = await db().query.stockEvents.findMany();
    const restock = events.find((e) => e.type === "restock")!;
    const job = await getQueue(QUEUES.fanout).getJob(jobIds.fanout(restock.id));
    expect(job?.data).toEqual({ eventId: restock.id });
    expect(job?.name).toBe("fanout");
  });

  it("falls back to the stored snapshot when the store fails", async () => {
    mocks.fetch.mockResolvedValueOnce(snapshot("1001", { M: false }));
    const resolve = createResolver({ db: db() });
    const first = await resolve("https://www.myntra.com/1001");
    await makeStale("1001");

    mocks.fetch.mockRejectedValue(new StoreFetchError("blocked", "captcha", { httpStatus: 403 }));
    const second = await resolve("https://www.myntra.com/1001");
    expect(second.id).toBe(first.id);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it("maps fetch failures to API errors and briefly remembers them", async () => {
    const resolve = createResolver({ db: db() });
    mocks.fetch.mockRejectedValue(new StoreFetchError("not_found", "404", { httpStatus: 404 }));
    expect(await codeOf(resolve("https://www.myntra.com/404"))).toBe("PRODUCT_NOT_FOUND");
    // a retry right away is answered from the failure cache, not by hitting the store again
    expect(await codeOf(resolve("https://www.myntra.com/404"))).toBe("PRODUCT_NOT_FOUND");
    expect(mocks.fetch).toHaveBeenCalledTimes(1);

    mocks.fetch.mockRejectedValue(new StoreFetchError("blocked", "captcha"));
    expect(await codeOf(resolve("https://www.myntra.com/403"))).toBe("STORE_BLOCKED");
    mocks.fetch.mockRejectedValue(new StoreFetchError("parse", "markup changed"));
    expect(await codeOf(resolve("https://www.myntra.com/500"))).toBe("UPSTREAM_ERROR");
    expect(await db().select().from(products)).toHaveLength(0);
  });

  it("waiters in other processes get the holder's failure without refetching", async () => {
    mocks.fetch.mockImplementation(async () => {
      await sleep(200);
      throw new StoreFetchError("blocked", "captcha");
    });
    const codes = await Promise.all(
      [createResolver({ db: db() }), createResolver({ db: db() })].map((r) => codeOf(r("https://www.myntra.com/1001"))),
    );
    expect(codes).toEqual(["STORE_BLOCKED", "STORE_BLOCKED"]);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("refuses disabled stores", async () => {
    await makeStore({ slug: "myntra", name: "Myntra", adapter: "myntra", domain: "myntra.com", enabled: false });
    expect(await codeOf(createResolver({ db: db() })("https://www.myntra.com/1001"))).toBe("UNSUPPORTED_STORE");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
