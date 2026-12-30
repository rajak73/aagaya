import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { ProductSnapshot, VariantSnapshot } from "@aagaya/stores";
import {
  applySnapshot,
  createDb,
  ensureStore,
  eq,
  products,
  reconcileWatcherCounts,
  recordCheckFailure,
  refreshWatcherCount,
  sql,
  stockEvents,
  users,
  variants,
  watches,
} from "../src";

const url = process.env.DATABASE_URL!;
if (!/_test/.test(url)) throw new Error(`refusing to run against non-test database ${url}`);
const h = createDb(url, { max: 10 });
const db = h.db;
let storeId: number;

const size = (label: string, inStock: boolean, pricePaise = 4_299_00): VariantSnapshot => ({
  externalId: label,
  sizeLabel: label,
  optionValues: { Size: label },
  inStock,
  pricePaise,
  mrpPaise: 4_999_00,
  sortOrder: Number(label.replace(/\D/g, "")),
});

let clock = Date.parse("2026-10-01T00:00:00Z");
const snap = (sizes: VariantSnapshot[], externalId = "shoe-1"): ProductSnapshot => ({
  externalId,
  canonicalUrl: `https://shop.test/p/${externalId}`,
  title: "Court Classic",
  brand: "Gully Sole",
  currency: "INR",
  variants: sizes,
  fetchedAt: new Date((clock += 1000)),
});

const apply = (s: ProductSnapshot) => applySnapshot(db, { storeId, adapter: "shopify", snapshot: s });
const events = async () =>
  (await db.select().from(stockEvents).orderBy(stockEvents.id)).map((e) => ({ type: e.type, variantId: e.variantId }));

beforeEach(async () => {
  await db.execute(sql`TRUNCATE stores, products, variants, stock_events, users, watches RESTART IDENTITY CASCADE`);
  storeId = (await ensureStore(db, { slug: "shop-test", name: "Shop", adapter: "shopify", domain: "shop.test" })).id;
});

afterAll(() => h.close());

describe("applySnapshot", () => {
  it("creates the listing and its sizes without events on first sight", async () => {
    const r = await apply(snap([size("UK 8", false), size("UK 9", true)]));
    expect(r).toMatchObject({ created: true, stale: false, events: [] });
    expect(await db.select().from(variants)).toHaveLength(2);
  });

  it("records each transition once: restock, sold out, price moves only while buyable", async () => {
    await apply(snap([size("UK 8", false), size("UK 9", true)]));
    const r = await apply(snap([size("UK 8", true), size("UK 9", true, 3_999_00)]));
    expect(r.events.map((e) => e.type).sort()).toEqual(["price_drop", "restock"]);
    const [uk8] = await db.select().from(variants).where(sql`size_label = 'UK 8'`);
    expect(uk8).toMatchObject({ inStock: true, restockCount: 1 });

    const again = await apply(snap([size("UK 8", true), size("UK 9", true, 3_999_00)]));
    expect(again.events).toEqual([]);

    const soldOut = await apply(snap([size("UK 8", false, 1_00), size("UK 9", true, 3_999_00)]));
    expect(soldOut.events.map((e) => e.type)).toEqual(["sold_out"]);
  });

  it("keeps a vanished size (stores hide sold-out sizes) and reports its return as a restock", async () => {
    await apply(snap([size("UK 8", true), size("UK 9", true)]));
    const gone = await apply(snap([size("UK 9", true)]));
    expect(gone.events.map((e) => e.type)).toEqual(["variant_removed"]);
    const [uk8] = await db.select().from(variants).where(sql`size_label = 'UK 8'`);
    expect(uk8).toMatchObject({ isActive: false, inStock: false });

    const back = await apply(snap([size("UK 8", true), size("UK 9", true)]));
    expect(back.events.map((e) => e.type)).toEqual(["restock"]);
  });

  it("ignores a snapshot older than the last applied one", async () => {
    const old = snap([size("UK 8", true)]);
    await apply(snap([size("UK 8", false)]));
    await apply(snap([size("UK 8", false)]));
    const r = await apply(old);
    expect(r.stale).toBe(true);
    expect(await events()).toEqual([]);
  });

  it("serialises concurrent applies: one listing row, one restock event", async () => {
    const first = await Promise.all(Array.from({ length: 6 }, () => apply(snap([size("UK 8", false)]))));
    expect(first.filter((r) => r.created)).toHaveLength(1);
    expect(await db.select().from(products)).toHaveLength(1);

    const restocks = await Promise.all(Array.from({ length: 6 }, () => apply(snap([size("UK 8", true)]))));
    expect(restocks.flatMap((r) => r.events).filter((e) => e.type === "restock")).toHaveLength(1);
    expect((await events()).filter((e) => e.type === "restock")).toHaveLength(1);
  });

  it("re-keys a size the merchant deleted and re-created, so its watchers still get the restock", async () => {
    await apply(snap([{ ...size("UK 9", false), externalId: "old-9" }, size("UK 8", true)]));
    const [before] = await db.select().from(variants).where(eq(variants.externalId, "old-9"));
    const r = await apply(snap([{ ...size("UK 9", true), externalId: "new-9" }, size("UK 8", true)]));
    expect(r.events).toEqual([{ id: expect.any(Number), type: "restock", variantId: before!.id }]);
    const rows = await db.select().from(variants);
    expect(rows).toHaveLength(2);
    expect(rows.find((v) => v.id === before!.id)).toMatchObject({ externalId: "new-9", inStock: true, restockCount: 1 });
  });

  it("re-arms alerted watches once their size sells out, vanishes or climbs back above the target", async () => {
    const { productId } = await apply(
      snap([size("UK 8", true), size("UK 9", true), size("UK 10", true), size("UK 11", true, 3_999_00)]),
    );
    const vs = await db.select().from(variants).orderBy(variants.sortOrder);
    const [u] = await db.insert(users).values({ phone: "+919800000004" }).returning();
    await db.insert(watches).values(
      vs.map((v) => ({ userId: u!.id, productId, variantId: v.id, status: "notified" as const, maxPricePaise: v.sizeLabel === "UK 11" ? 4_000_00 : null })),
    );

    await apply(snap([size("UK 8", false), size("UK 9", true), size("UK 11", true)]));
    const ws = await db.select({ size: variants.sizeLabel, status: watches.status }).from(watches).innerJoin(variants, eq(variants.id, watches.variantId));
    expect(Object.fromEntries(ws.map((w) => [w.size, w.status]))).toEqual({
      "UK 8": "active",
      "UK 9": "notified",
      "UK 10": "active",
      "UK 11": "active",
    });
    // Alerted or re-armed, every one of them keeps the listing polled.
    expect(await refreshWatcherCount(db, productId)).toBe(4);
  });

  it("skips writing sizes that didn't change", async () => {
    await apply(snap([size("UK 8", false), size("UK 9", true)]));
    const before = await db.select({ id: variants.id, at: variants.updatedAt }).from(variants);
    await apply(snap([size("UK 8", false), size("UK 9", true)]));
    const after = await db.select({ id: variants.id, at: variants.updatedAt }).from(variants);
    expect(after).toEqual(before);
  });

  it("does not consume a product id per check", async () => {
    for (let i = 0; i < 10; i++) await apply(snap([size("UK 8", i % 2 === 0)]));
    const second = await apply(snap([size("M", true)], "tee-1"));
    expect(second.productId).toBe(2);
  });
});

describe("refreshWatcherCount", () => {
  it("counts after taking the listing lock, so a racing writer can't write a stale count", async () => {
    const { productId } = await apply(snap([size("M", true), size("L", false)]));
    const [m, l] = await db.select().from(variants).orderBy(variants.sortOrder);
    const [u1, u2] = await db.insert(users).values([{ phone: "+919800000001" }, { phone: "+919800000002" }]).returning();
    const [w1] = await db.insert(watches).values({ userId: u1!.id, productId, variantId: m!.id }).returning();
    await refreshWatcherCount(db, productId);

    let pauseChanged!: () => void;
    let createRefreshed!: () => void;
    const changed = new Promise<void>((r) => (pauseChanged = r));
    const refreshed = new Promise<void>((r) => (createRefreshed = r));

    // A pause of w1 refreshes while the create below holds the listing lock.
    const pause = db.transaction(async (tx) => {
      await tx.update(watches).set({ status: "paused" }).where(eq(watches.id, w1!.id));
      pauseChanged();
      await refreshed;
      await refreshWatcherCount(tx, productId);
    });
    const create = db.transaction(async (tx) => {
      await changed;
      await tx.insert(watches).values({ userId: u2!.id, productId, variantId: l!.id });
      await refreshWatcherCount(tx, productId);
      createRefreshed();
      await new Promise((r) => setTimeout(r, 300)); // let the pause block on the lock
    });
    await Promise.all([pause, create]);

    const [p] = await db.select({ n: products.watcherCount }).from(products).where(eq(products.id, productId));
    expect(p!.n).toBe(1);
  });

  it("reconcile fixes drifted counts", async () => {
    const { productId } = await apply(snap([size("M", false)]));
    const [m] = await db.select().from(variants);
    const [u] = await db.insert(users).values({ phone: "+919800000003" }).returning();
    await db.insert(watches).values({ userId: u!.id, productId, variantId: m!.id });
    expect(await reconcileWatcherCounts(db)).toEqual([productId]);
    const [p] = await db.select({ n: products.watcherCount }).from(products);
    expect(p!.n).toBe(1);
    expect(await reconcileWatcherCounts(db)).toEqual([]);
  });
});

describe("recordCheckFailure", () => {
  it("backs off and parks unsupported listings for a week", async () => {
    const { productId } = await apply(snap([size("UK 8", false)]));
    await db.update(products).set({ watcherCount: 3 }).where(sql`id = ${productId}`);

    const net = await recordCheckFailure(db, { productId, adapter: "shopify", kind: "network", message: "timeout" });
    expect(net).toMatchObject({ consecutiveFailures: 1, status: "error" });
    const delay = (d: Date) => (d.getTime() - Date.now()) / 1000;
    expect(delay(net.nextCheckAt)).toBeGreaterThan(300 * 2 * 0.8);

    // It has been fetched before, so a non-JSON page is a transient glitch, not "unsupported".
    const glitch = await recordCheckFailure(db, { productId, adapter: "shopify", kind: "unsupported", message: "HTML" });
    expect(glitch.status).toBe("error");
    expect(delay(glitch.nextCheckAt)).toBeLessThan(3600 * 1.2);

    const [fresh] = await db
      .insert(products)
      .values({ storeId, externalId: "never-fetched", url: "https://shop.test/p/x", title: "x", watcherCount: 1 })
      .returning();
    const parked = await recordCheckFailure(db, { productId: fresh!.id, adapter: "shopify", kind: "unsupported", message: "USD" });
    expect(parked.status).toBe("not_found");
    expect(delay(parked.nextCheckAt)).toBeGreaterThan(6 * 24 * 3600);
  });

  it("gives up only after a streak of not_found, not after mixed failures", async () => {
    const { productId } = await apply(snap([size("UK 8", false)]));
    await db.update(products).set({ watcherCount: 3 }).where(eq(products.id, productId));
    const delay = (d: Date) => (d.getTime() - Date.now()) / 1000;
    for (let i = 0; i < 11; i++) await recordCheckFailure(db, { productId, adapter: "ajio", kind: "blocked", message: "akamai" });
    const once = await recordCheckFailure(db, { productId, adapter: "ajio", kind: "not_found", message: "404" });
    expect(delay(once.nextCheckAt)).toBeLessThan(3600 * 1.2);
    let last = once;
    for (let i = 0; i < 11; i++) last = await recordCheckFailure(db, { productId, adapter: "ajio", kind: "not_found", message: "404" });
    expect(delay(last.nextCheckAt)).toBeGreaterThan(6 * 24 * 3600);
  });
});
