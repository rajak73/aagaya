import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, products, sql, stores, type DbHandle } from "@aagaya/db";
import { CHECK_LEASE_SEC, jobIds } from "@aagaya/shared";
import { Queues } from "../src/queues";
import { Scheduler, adapterCapacity, claimDueListings } from "../src/scheduler";
import { clearPrefix, createStore, memoryLogger, resetDb, testDb, testRedis, uniquePrefix } from "./helpers";

let h: DbHandle;
let h2: DbHandle;
const redis = testRedis();
const prefix = uniquePrefix("scheduler");
let queues: Queues;

/** Insert bare listings directly: the scheduler only looks at watcher_count / next_check_at / store. */
async function insertListings(storeId: number, n: number, o: { watchers?: number; dueInSec?: number; tag?: string } = {}) {
  const rows = Array.from({ length: n }, (_, i) => ({
    storeId,
    externalId: `${o.tag ?? "p"}-${i}`,
    url: `https://store.test/${o.tag ?? "p"}-${i}`,
    title: `Listing ${i}`,
    watcherCount: o.watchers ?? 1,
    nextCheckAt: new Date(Date.now() + (o.dueInSec ?? -5) * 1000),
  }));
  const out = await h.db.insert(products).values(rows).returning({ id: products.id });
  return out.map((r) => r.id);
}

beforeAll(() => {
  h = testDb();
  h2 = testDb();
  queues = new Queues(redis, prefix);
});
beforeEach(async () => {
  await resetDb(h.db);
  await clearPrefix(redis, prefix);
});
afterEach(async () => clearPrefix(redis, prefix));
afterAll(async () => {
  await queues.close();
  await redis.quit();
  await h.close();
  await h2.close();
});

describe("claimDueListings", () => {
  it("claims only watched, due listings of enabled stores, and leases them", async () => {
    const demo = await createStore(h.db, "demo");
    const off = await createStore(h.db, "shopify", { enabled: false });
    const [due] = await insertListings(demo.id, 1, { tag: "due" });
    await insertListings(demo.id, 1, { tag: "unwatched", watchers: 0 });
    await insertListings(demo.id, 1, { tag: "later", dueInSec: 300 });
    await insertListings(off.id, 1, { tag: "disabled" });

    const before = Date.now();
    const claimed = await claimDueListings(h.db, { limit: 100 });
    expect(claimed).toEqual([{ productId: due, adapter: "demo" }]);

    const [row] = await h.db.select().from(products).where(eq(products.id, due!));
    const leaseMs = row!.nextCheckAt.getTime() - before;
    expect(leaseMs).toBeGreaterThan((CHECK_LEASE_SEC - 5) * 1000);
    expect(leaseMs).toBeLessThan((CHECK_LEASE_SEC + 5) * 1000);

    // Leased: not due any more.
    expect(await claimDueListings(h.db, { limit: 100 })).toEqual([]);
  });

  it("never claims listings with 0 watchers, however overdue", async () => {
    const demo = await createStore(h.db, "demo");
    await insertListings(demo.id, 20, { watchers: 0, dueInSec: -86_400 });
    expect(await claimDueListings(h.db, { limit: 100 })).toEqual([]);
  });

  it("two concurrent claimers never claim the same listing", async () => {
    const demo = await createStore(h.db, "demo");
    const shop = await createStore(h.db, "shopify");
    const ids = [
      ...(await insertListings(demo.id, 200, { tag: "d" })),
      ...(await insertListings(shop.id, 100, { tag: "s" })),
    ];
    await insertListings(demo.id, 50, { tag: "zero", watchers: 0 });

    const drain = async (db: DbHandle["db"]) => {
      const got: number[] = [];
      for (;;) {
        const batch = await claimDueListings(db, { limit: 7 });
        if (!batch.length) return got;
        got.push(...batch.map((c) => c.productId));
      }
    };
    const [a, b] = await Promise.all([drain(h.db), drain(h2.db)]);
    const all = [...a, ...b];
    expect(new Set(all).size).toBe(all.length); // no listing claimed twice
    expect(new Set(all)).toEqual(new Set(ids)); // every watched listing claimed exactly once
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
  });
});

describe("Scheduler.tick", () => {
  it("enqueues one check job per listing on its adapter queue, with the dedupe job id", async () => {
    const demo = await createStore(h.db, "demo");
    const shop = await createStore(h.db, "shopify");
    const d = await insertListings(demo.id, 5, { tag: "d" });
    const s = await insertListings(shop.id, 3, { tag: "s" });

    const scheduler = new Scheduler({ db: h.db, queues, log: memoryLogger() });
    const claimed = await scheduler.tick();
    expect(claimed).toHaveLength(8);

    const demoJobs = await queues.check.demo.getJobs(["waiting", "prioritized"]);
    const shopJobs = await queues.check.shopify.getJobs(["waiting", "prioritized"]);
    expect(demoJobs.map((j) => j.id).sort()).toEqual(d.map(jobIds.check).sort());
    expect(shopJobs.map((j) => j.id).sort()).toEqual(s.map(jobIds.check).sort());
    expect(demoJobs[0]!.data.reason).toBe("scheduled");

    // Leased, so a second tick adds nothing.
    expect(await scheduler.tick()).toHaveLength(0);
    expect(await queues.check.demo.count()).toBe(5);
  });

  it("a listing whose lease expired while its job is still queued is not queued twice", async () => {
    const demo = await createStore(h.db, "demo");
    await insertListings(demo.id, 3);
    const scheduler = new Scheduler({ db: h.db, queues, log: memoryLogger() });
    await scheduler.tick();
    await h.db.execute(sql`UPDATE products SET next_check_at = now() - interval '1 second'`);
    expect(await scheduler.tick()).toHaveLength(3); // re-claimed...
    expect(await queues.check.demo.count()).toBe(3); // ...but the job id dedupes it
  });

  it("applies backpressure: never claims more than the store's rate limit can check within a lease", async () => {
    const myntra = await createStore(h.db, "myntra");
    await insertListings(myntra.id, 100);
    const scheduler = new Scheduler({ db: h.db, queues, log: memoryLogger() });
    const cap = adapterCapacity("myntra", 0);
    expect(cap).toBe(32); // 20/min * 120s lease * 0.8 headroom

    expect(await scheduler.tick()).toHaveLength(cap);
    expect(await scheduler.tick()).toHaveLength(0); // queue is full
    const stillDue = await h.db.execute(sql`SELECT count(*)::int AS n FROM products WHERE next_check_at <= now()`);
    expect(stillDue[0]!.n).toBe(100 - cap);
  });

  it("skips disabled stores", async () => {
    const demo = await createStore(h.db, "demo");
    await insertListings(demo.id, 2);
    await h.db.update(stores).set({ enabled: false });
    expect(await new Scheduler({ db: h.db, queues, log: memoryLogger() }).tick()).toHaveLength(0);
  });
});
