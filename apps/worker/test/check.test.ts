import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, products, stockEvents, variants, type DbHandle } from "@aagaya/db";
import { StoreFetchError } from "@aagaya/stores";
import { startWorker } from "../src/app";
import { runCheck, type CheckDeps } from "../src/jobs/check";
import {
  FakeStore,
  addWatches,
  clearPrefix,
  createListing,
  createStore,
  createUser,
  makeDue,
  memoryLogger,
  resetDb,
  testConfig,
  testDb,
  testRedis,
  uniquePrefix,
  waitFor,
} from "./helpers";

let h: DbHandle;
const redis = testRedis();

beforeAll(() => {
  h = testDb();
});
beforeEach(async () => resetDb(h.db));
afterAll(async () => {
  await redis.quit();
  await h.close();
});

const UK = ["UK 7", "UK 8", "UK 9", "UK 10"];
const soldOut = (labels: string[]) => labels.map((label) => ({ label, inStock: false }));

describe("dedupe: one fetch per listing per cycle", () => {
  it("50 users x 3 sizes of one listing (plus another listing) cost exactly one fetch per listing per cycle", async () => {
    const prefix = uniquePrefix("dedupe");
    const fake = new FakeStore();
    const demo = await createStore(h.db, "demo");
    const shop = await createStore(h.db, "shopify");
    const a = await createListing(h.db, demo, fake, "masala", soldOut(UK));
    const b = await createListing(h.db, shop, fake, "marine", soldOut(UK), { title: "Retro Hi 'Marine Drive'" });

    const userIds = await Promise.all(Array.from({ length: 50 }, () => createUser(h.db)));
    await addWatches(
      h.db,
      userIds.flatMap((userId) =>
        ["UK 8", "UK 9", "UK 10"].map((size) => ({ userId, productId: a.productId, variantId: a.sizeIds[size]! })),
      ),
    );
    await addWatches(h.db, userIds.slice(0, 10).map((userId) => ({ userId, productId: b.productId, variantId: b.sizeIds["UK 9"]! })));
    const [pa] = await h.db.select().from(products).where(eq(products.id, a.productId));
    expect(pa!.watcherCount).toBe(150);

    fake.calls.clear();
    const app = await startWorker({
      db: h.db,
      redis,
      prefix,
      config: testConfig(),
      fetchProduct: fake.fetch,
      log: memoryLogger(),
      features: { scheduler: false, telegramBot: false, maintenance: false, summary: false },
    });
    try {
      const cycle = async (n: number) => {
        await makeDue(h.db);
        // Several scheduler ticks (as if from several worker processes) within one cycle.
        for (let i = 0; i < 3; i++) await app.scheduler.tick();
        await waitFor(() => fake.calls.get("masala") === n && fake.calls.get("marine") === n, 10_000, `cycle ${n}`);
        await waitFor(async () => (await app.queues.check.demo.count()) + (await app.queues.check.shopify.count()) === 0);
      };
      await cycle(1);
      await cycle(2);
      // Nothing is due after a successful check: more ticks fetch nothing.
      for (let i = 0; i < 3; i++) await app.scheduler.tick();
      await new Promise((r) => setTimeout(r, 300));
      expect(Object.fromEntries(fake.calls)).toEqual({ masala: 2, marine: 2 });
    } finally {
      await app.close();
      await clearPrefix(redis, prefix);
    }
  });
});

describe("runCheck", () => {
  const setup = async (adapter: "shopify" | "demo" = "shopify") => {
    const fake = new FakeStore();
    const store = await createStore(h.db, adapter);
    const listing = await createListing(h.db, store, fake, "kicks", soldOut(UK));
    const userId = await createUser(h.db);
    await addWatches(h.db, [{ userId, productId: listing.productId, variantId: listing.sizeIds["UK 9"]! }]);
    const fanouts: number[] = [];
    const deps: CheckDeps = {
      db: h.db,
      fetchProduct: fake.fetch,
      fetchContext: {},
      enqueueFanouts: async (ids) => void fanouts.push(...ids),
      log: memoryLogger(),
    };
    const product = async () => (await h.db.select().from(products).where(eq(products.id, listing.productId)))[0]!;
    return { fake, listing, deps, fanouts, product };
  };

  it("restock: applies the snapshot and enqueues a fanout for the restock event only", async () => {
    const { fake, listing, deps, fanouts } = await setup();
    fake.setSize("kicks", "UK 9", { inStock: true });
    fake.setSize("kicks", "UK 7", { inStock: true });
    const out = await runCheck(deps, { productId: listing.productId, reason: "scheduled" });
    expect(out.status).toBe("ok");
    const events = await h.db.select().from(stockEvents).where(eq(stockEvents.productId, listing.productId));
    expect(events.map((e) => e.type).sort()).toEqual(["restock", "restock"]);
    expect(fanouts.sort()).toEqual(events.map((e) => e.id).sort());
  });

  it("StoreFetchError: records the failure with exponential backoff and the right status", async () => {
    const { fake, listing, deps, product, fanouts } = await setup("shopify");
    fake.failures.set("kicks", new StoreFetchError("blocked", "captcha wall", { httpStatus: 403 }));

    const t0 = Date.now();
    expect(await runCheck(deps, { productId: listing.productId, reason: "scheduled" })).toMatchObject({
      status: "failed",
      kind: "blocked",
    });
    let p = await product();
    expect(p.status).toBe("blocked");
    expect(p.consecutiveFailures).toBe(1);
    expect(p.lastError).toBe("blocked: captcha wall");
    // shopify, 1 watcher: base 300s, doubled once, ±15% jitter
    let delay = (p.nextCheckAt.getTime() - t0) / 1000;
    expect(delay).toBeGreaterThan(600 * 0.85 - 2);
    expect(delay).toBeLessThan(600 * 1.15 + 2);

    await runCheck(deps, { productId: listing.productId, reason: "scheduled" });
    p = await product();
    expect(p.consecutiveFailures).toBe(2);
    delay = (p.nextCheckAt.getTime() - Date.now()) / 1000;
    expect(delay).toBeGreaterThan(1200 * 0.85 - 2);

    // Unknown errors count as network failures.
    fake.failures.set("kicks", new TypeError("fetch failed"));
    expect(await runCheck(deps, { productId: listing.productId, reason: "scheduled" })).toMatchObject({ kind: "network" });
    p = await product();
    expect(p.status).toBe("error");
    expect(p.lastError).toBe("network: fetch failed");
    expect(p.consecutiveFailures).toBe(3);

    // Recovery resets the streak.
    fake.failures.delete("kicks");
    expect((await runCheck(deps, { productId: listing.productId, reason: "scheduled" })).status).toBe("ok");
    p = await product();
    expect(p.status).toBe("active");
    expect(p.consecutiveFailures).toBe(0);
    expect(p.lastError).toBeNull();
    expect(fanouts).toEqual([]);
  });

  it("not_found marks the listing not_found", async () => {
    const { fake, listing, deps, product } = await setup();
    fake.failures.set("kicks", new StoreFetchError("not_found", "404 from store", { httpStatus: 404 }));
    await runCheck(deps, { productId: listing.productId, reason: "scheduled" });
    expect((await product()).status).toBe("not_found");
  });

  it("a snapshot with no sizes is a parse failure, not 'every size removed'", async () => {
    const { listing, deps, product } = await setup();
    deps.fetchProduct = async (parsed) => ({
      externalId: parsed.externalId,
      canonicalUrl: parsed.canonicalUrl,
      title: "Kicks",
      currency: "INR",
      variants: [],
      fetchedAt: new Date(),
    });
    expect(await runCheck(deps, { productId: listing.productId, reason: "scheduled" })).toMatchObject({ kind: "parse" });
    expect((await product()).consecutiveFailures).toBe(1);
    const vs = await h.db.select().from(variants).where(eq(variants.productId, listing.productId));
    expect(vs.every((v) => v.isActive)).toBe(true);
    expect(await h.db.select().from(stockEvents)).toHaveLength(0);
  });

  it("builds the request from the stored row and keeps a mismatched listing id on our row", async () => {
    const { fake, listing, deps } = await setup();
    const seen: unknown[] = [];
    deps.fetchContext = { demoStoreBaseUrl: "http://demo.test", proxyUrl: "http://proxy.test:8080" };
    deps.fetchProduct = async (parsed, ctx) => {
      seen.push(parsed, ctx);
      const snap = await fake.fetch(parsed);
      return { ...snap, externalId: "renamed-handle" };
    };
    await runCheck(deps, { productId: listing.productId, reason: "manual" });
    expect(seen[0]).toEqual({
      adapter: "shopify",
      storeSlug: "shopify",
      domain: "shopify.test",
      externalId: "kicks",
      canonicalUrl: "https://store.test/p/kicks",
    });
    expect(seen[1]).toEqual({ demoStoreBaseUrl: "http://demo.test", proxyUrl: "http://proxy.test:8080" });
    expect(await h.db.select().from(products)).toHaveLength(1);
  });

  it("a manual / demo_toggle check of a listing with 0 watchers still applies the snapshot", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "demo");
    const listing = await createListing(h.db, store, fake, "lonely", soldOut(UK));
    fake.setSize("lonely", "UK 8", { inStock: true });
    const fanouts: number[] = [];
    const out = await runCheck(
      { db: h.db, fetchProduct: fake.fetch, fetchContext: {}, enqueueFanouts: async (ids) => void fanouts.push(...ids), log: memoryLogger() },
      { productId: listing.productId, reason: "demo_toggle" },
    );
    expect(out.status).toBe("ok");
    const [v] = await h.db.select().from(variants).where(eq(variants.id, listing.sizeIds["UK 8"]!));
    expect(v!.inStock).toBe(true);
    expect(fanouts).toHaveLength(1); // harmless: the fanout finds no watchers
  });

  it("skips gracefully when the listing no longer exists", async () => {
    const out = await runCheck(
      { db: h.db, fetchProduct: new FakeStore().fetch, fetchContext: {}, enqueueFanouts: async () => {}, log: memoryLogger() },
      { productId: 999_999, reason: "manual" },
    );
    expect(out).toEqual({ status: "skipped", reason: "listing not found" });
  });
});
