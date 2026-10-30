import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, products, stores } from "@aagaya/db";
import { jobIds, PRODUCT_FRESHNESS_SEC, QUEUES } from "@aagaya/shared";
import { StoreFetchError, type ParsedProductUrl, type ProductSnapshot } from "@aagaya/stores";
import { AppError } from "@/server/errors";
import { getQueue } from "@/server/queues";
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

describe("resolve: input handling", () => {
  it("INVALID_URL when there is no link, UNSUPPORTED_STORE for other stores", async () => {
    const resolve = createResolver({ db: db() });
    expect(await codeOf(resolve("these shoes are lit"))).toBe("INVALID_URL");
    expect(await codeOf(resolve("check https://www.amazon.in/dp/B0123"))).toBe("UNSUPPORTED_STORE");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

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
