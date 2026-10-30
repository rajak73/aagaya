import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { ProductSnapshot, VariantSnapshot } from "@aagaya/stores";
import { applySnapshot, createDb, ensureStore, products, recordCheckFailure, sql, stockEvents, variants } from "../src";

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
  await db.execute(sql`TRUNCATE stores, products, variants, stock_events RESTART IDENTITY CASCADE`);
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

  it("does not consume a product id per check", async () => {
    for (let i = 0; i < 10; i++) await apply(snap([size("UK 8", i % 2 === 0)]));
    const second = await apply(snap([size("M", true)], "tee-1"));
    expect(second.productId).toBe(2);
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

    const unsupported = await recordCheckFailure(db, { productId, adapter: "shopify", kind: "unsupported", message: "USD" });
    expect(unsupported.status).toBe("not_found");
    expect(delay(unsupported.nextCheckAt)).toBeGreaterThan(6 * 24 * 3600);
  });
});
