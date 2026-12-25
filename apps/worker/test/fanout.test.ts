import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  and,
  asc,
  eq,
  notifications,
  products,
  applySnapshot,
  refreshWatcherCount,
  sql,
  stockEvents,
  variants,
  watches,
  type DbHandle,
} from "@aagaya/db";
import type { ChannelPolicy } from "../src/channels";
import { SEND_CHANNELS, Queues } from "../src/queues";
import { runCheck } from "../src/jobs/check";
import { runFanout, type FanoutDeps } from "../src/jobs/fanout";
import {
  FakeStore,
  addWatches,
  clearPrefix,
  createListing,
  createStore,
  createUser,
  memoryLogger,
  resetDb,
  testDb,
  testRedis,
  uniquePrefix,
  DEV_CHANNELS,
  TEST_LINK_SECRET,
} from "./helpers";
import { signedNotificationPath } from "@aagaya/shared/signing";

let h: DbHandle;
const redis = testRedis();
const prefix = uniquePrefix("fanout");
let queues: Queues;

beforeAll(() => {
  h = testDb();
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
});

const deps = (over: Partial<FanoutDeps> = {}): FanoutDeps => ({
  db: h.db,
  appUrl: "http://localhost:3000",
  linkSecret: TEST_LINK_SECRET,
  channels: DEV_CHANNELS,
  enqueueSends: (items) => queues.addSends(items),
  log: memoryLogger(),
  ...over,
});

async function sendJobCount(): Promise<number> {
  let n = 0;
  for (const c of SEND_CHANNELS) n += await queues.send[c].count();
  return n;
}

/** Run a check through the fake store and return the alerting event ids it produced. */
async function check(fake: FakeStore, productId: number): Promise<number[]> {
  const ids: number[] = [];
  const out = await runCheck(
    { db: h.db, fetchProduct: fake.fetch, fetchContext: {}, enqueueFanouts: async (e) => void ids.push(...e), log: memoryLogger() },
    { productId, reason: "scheduled" },
  );
  expect(out.status).toBe("ok");
  return ids;
}

const watchRows = (productId: number) =>
  h.db.select().from(watches).where(eq(watches.productId, productId)).orderBy(asc(watches.id));

describe("maxPricePaise rules", () => {
  it("restock alerts everyone except watches capped below the current price", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "myntra", { name: "Myntra" });
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: false }], { pricePaise: 429_900 });
    const [noCap, above, below, exact] = await Promise.all([1, 2, 3, 4].map(() => createUser(h.db)));
    const v = l.sizeIds["UK 9"]!;
    await addWatches(h.db, [
      { userId: noCap!, productId: l.productId, variantId: v },
      { userId: above!, productId: l.productId, variantId: v, maxPricePaise: 500_000 },
      { userId: below!, productId: l.productId, variantId: v, maxPricePaise: 400_000 },
      { userId: exact!, productId: l.productId, variantId: v, maxPricePaise: 429_900 },
    ]);

    fake.setSize("masala", "UK 9", { inStock: true });
    const [eventId] = await check(fake, l.productId);
    const res = await runFanout(deps(), eventId!);
    expect(res).toMatchObject({ status: "done", notified: 3, priceSkipped: 1 });

    const ws = await watchRows(l.productId);
    const byUser = Object.fromEntries(ws.map((w) => [w.userId, w]));
    expect(byUser[noCap!]!.status).toBe("notified");
    expect(byUser[above!]!.status).toBe("notified");
    expect(byUser[exact!]!.status).toBe("notified");
    expect(byUser[below!]!.status).toBe("active");
    expect(byUser[noCap!]!.notifyCount).toBe(1);
    expect(byUser[noCap!]!.notifiedAt).toBeInstanceOf(Date);

    const inbox = await h.db.select().from(notifications).where(eq(notifications.channel, "inapp"));
    expect(inbox.map((n) => n.userId).sort()).toEqual([noCap, above, exact].sort());
    expect(inbox[0]!.title).toBe("Aa gaya! UK 9 is back 🎉");
    expect(inbox[0]!.body).toBe(
      "Gully Sole Court Classic Lo 'Masala' (Turmeric / White) — UK 9 is back in stock on Myntra at ₹4,299. Jaldi karo, it may not last!",
    );
    expect(inbox[0]!.status).toBe("sent");
    expect(inbox[0]!.provider).toBe("inapp");
    expect(inbox[0]!.url).toBe(`http://localhost:3000${signedNotificationPath(inbox[0]!.id, TEST_LINK_SECRET)}`);

    // Alerted watches still count: they keep the listing polled so they can re-arm.
    const [p] = await h.db.select().from(products).where(eq(products.id, l.productId));
    expect(p!.watcherCount).toBe(4);
  });

  it("price_drop alerts only capped watches the new price now meets", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "ajio", { name: "Ajio" });
    const l = await createListing(h.db, store, fake, "tee", [{ label: "M", inStock: true }], {
      title: "Chai & Chill Oversized Tee",
      brand: "Tapri Tees",
      colorLabel: "Washed Black",
      pricePaise: 500_000,
    });
    const [met, notMet, noCap] = await Promise.all([1, 2, 3].map(() => createUser(h.db)));
    const v = l.sizeIds["M"]!;
    await addWatches(h.db, [
      { userId: met!, productId: l.productId, variantId: v, maxPricePaise: 400_000 },
      { userId: notMet!, productId: l.productId, variantId: v, maxPricePaise: 300_000 },
      { userId: noCap!, productId: l.productId, variantId: v },
    ]);

    fake.setSize("tee", "M", { pricePaise: 350_000 });
    const [eventId] = await check(fake, l.productId);
    const [ev] = await h.db.select().from(stockEvents).where(eq(stockEvents.id, eventId!));
    expect(ev!.type).toBe("price_drop");

    const res = await runFanout(deps(), eventId!);
    expect(res).toMatchObject({ notified: 1, priceSkipped: 2 });
    const ws = Object.fromEntries((await watchRows(l.productId)).map((w) => [w.userId, w.status]));
    expect(ws).toEqual({ [met!]: "notified", [notMet!]: "active", [noCap!]: "active" });

    const [n] = await h.db.select().from(notifications).where(eq(notifications.channel, "inapp"));
    expect(n!.userId).toBe(met);
    expect(n!.title).toBe("Price drop! Size M now ₹3,500 📉");
    expect(n!.body).toBe(
      "Tapri Tees Chai & Chill Oversized Tee (Washed Black) — Size M dropped from ₹5,000 to ₹3,500 on Ajio, within your ₹4,000 budget. Mauka hai, grab it before it's gone!",
    );
  });
});

describe("channels", () => {
  it("creates inapp for everyone plus one row per reachable channel, and send jobs only for those", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "demo");
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: false }]);
    const v = l.sizeIds["UK 9"]!;
    const everything = await createUser(h.db, { email: "a@x.test", emailOptIn: true, telegramChatId: "111", pushEndpoints: 2 });
    const optedOut = await createUser(h.db, { whatsappOptIn: false, email: "b@x.test", emailOptIn: false });
    const noPhone = await createUser(h.db, { phone: null, telegramChatId: "222" });
    await addWatches(h.db, [everything, optedOut, noPhone].map((userId) => ({ userId, productId: l.productId, variantId: v })));

    fake.setSize("masala", "UK 9", { inStock: true });
    const [eventId] = await check(fake, l.productId);
    await runFanout(deps(), eventId!);

    const rows = await h.db.select().from(notifications);
    const channelsOf = (u: string) => rows.filter((r) => r.userId === u).map((r) => r.channel).sort();
    expect(channelsOf(everything)).toEqual(["email", "inapp", "telegram", "webpush", "whatsapp"]);
    expect(channelsOf(optedOut)).toEqual(["inapp"]);
    expect(channelsOf(noPhone)).toEqual(["inapp", "telegram"]);
    expect(rows.filter((r) => r.channel !== "inapp").every((r) => r.status === "pending")).toBe(true);
    expect(await sendJobCount()).toBe(5);
    expect(await queues.send.webpush.count()).toBe(1); // one row per user, not per browser
  });
});

describe("channel rules", () => {
  const prod = (configured: Partial<ChannelPolicy["configured"]>): ChannelPolicy => ({
    production: true,
    configured: { whatsapp: false, telegram: false, email: false, webpush: false, ...configured },
  });

  /** One restock on a listing of `adapter`, watched by a user reachable on every channel (+ an unconfirmed-email user). */
  async function restock(adapter: "demo" | "myntra") {
    const fake = new FakeStore();
    const store = await createStore(h.db, adapter, { name: adapter === "demo" ? "Demo Store" : "Myntra" });
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: false }]);
    const all = await createUser(h.db, { email: "a@x.test", emailOptIn: true, telegramChatId: "111", pushEndpoints: 1 });
    const unconfirmed = await createUser(h.db, { email: "b@x.test", emailOptIn: true, emailVerified: false });
    await addWatches(h.db, [all, unconfirmed].map((userId) => ({ userId, productId: l.productId, variantId: l.sizeIds["UK 9"]! })));
    fake.setSize("masala", "UK 9", { inStock: true });
    const [eventId] = await check(fake, l.productId);
    return { eventId: eventId!, all, unconfirmed };
  }
  const channelsOf = async (userId: string) =>
    (await h.db.select().from(notifications).where(eq(notifications.userId, userId))).map((r) => r.channel).sort();

  it("email needs a confirmed address (and opt-in)", async () => {
    const { eventId, all, unconfirmed } = await restock("myntra");
    await runFanout(deps(), eventId);
    expect(await channelsOf(all)).toEqual(["email", "inapp", "telegram", "webpush", "whatsapp"]);
    expect(await channelsOf(unconfirmed)).toEqual(["inapp", "whatsapp"]);
  });

  it("production: no rows (or sends) for channels that aren't configured", async () => {
    const { eventId, all } = await restock("myntra");
    await runFanout(deps({ channels: prod({ telegram: true, webpush: true }) }), eventId);
    expect(await channelsOf(all)).toEqual(["inapp", "telegram", "webpush"]);
    expect(await queues.send.whatsapp.count()).toBe(0);
    expect(await queues.send.email.count()).toBe(0);
    expect(await sendJobCount()).toBe(2);
  });

  it("production: demo-store alerts only go in-app and by web push, whatever is configured", async () => {
    const { eventId, all, unconfirmed } = await restock("demo");
    await runFanout(deps({ channels: prod({ whatsapp: true, telegram: true, email: true, webpush: true }) }), eventId);
    expect(await channelsOf(all)).toEqual(["inapp", "webpush"]);
    expect(await channelsOf(unconfirmed)).toEqual(["inapp"]);
    expect(await sendJobCount()).toBe(1);
  });

  it("development: demo-store alerts still use every channel (dev outbox)", async () => {
    const { eventId, all } = await restock("demo");
    await runFanout(deps(), eventId);
    expect(await channelsOf(all)).toEqual(["email", "inapp", "telegram", "webpush", "whatsapp"]);
  });
});

describe("alert copy for multi-colour listings", () => {
  it("names the colour (and other non-size options) of the size that came back", async () => {
    const store = await createStore(h.db, "shopify", { name: "Nobero" });
    const variant = (id: string, color: string, fit: string, size: string, inStock: boolean, sortOrder: number) => ({
      externalId: id,
      sizeLabel: size,
      colorLabel: color,
      optionValues: { Color: color, Fit: fit, Size: size },
      inStock,
      pricePaise: 139_900,
      mrpPaise: 179_900,
      sortOrder,
    });
    const snap = (inStock: boolean) => ({
      externalId: "classic-hoodie",
      canonicalUrl: "https://nobero.com/products/classic-hoodie",
      title: "Nobero Classic Hoodie",
      brand: "Nobero",
      colorLabel: null,
      currency: "INR" as const,
      pricePaise: 139_900,
      mrpPaise: 179_900,
      variants: [variant("1", "Almond Buff", "Oversized", "M", inStock, 0), variant("2", "Navy Blue", "Oversized", "M", true, 1)],
      fetchedAt: new Date(),
    });
    const created = await applySnapshot(h.db, { storeId: store.id, adapter: "shopify", snapshot: snap(false) });
    const [almondM] = await h.db.select().from(variants).where(and(eq(variants.productId, created.productId), eq(variants.externalId, "1")));
    const userId = await createUser(h.db);
    await addWatches(h.db, [{ userId, productId: created.productId, variantId: almondM!.id }]);

    const applied = await applySnapshot(h.db, { storeId: store.id, adapter: "shopify", snapshot: snap(true) });
    await runFanout(deps(), applied.events.find((e) => e.type === "restock")!.id);
    const [n] = await h.db.select().from(notifications).where(eq(notifications.channel, "inapp"));
    expect(n!.body).toBe(
      "Nobero Classic Hoodie (Almond Buff / Oversized) — Size M is back in stock on Nobero at ₹1,399 (22% off). Jaldi karo, it may not last!",
    );
  });
});

describe("idempotency", () => {
  async function scenario(watchers: number) {
    const fake = new FakeStore();
    const store = await createStore(h.db, "demo");
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: false }]);
    const userIds: string[] = [];
    for (let i = 0; i < watchers; i++) userIds.push(await createUser(h.db, { telegramChatId: `chat-${i}` }));
    await addWatches(h.db, userIds.map((userId) => ({ userId, productId: l.productId, variantId: l.sizeIds["UK 9"]! })));
    fake.setSize("masala", "UK 9", { inStock: true });
    const [eventId] = await check(fake, l.productId);
    return { l, eventId: eventId!, userIds };
  }

  it("running the same fanout twice creates no duplicate notifications or sends", async () => {
    const { l, eventId } = await scenario(12);
    await runFanout(deps({ batchSize: 5 }), eventId);
    const rows1 = await h.db.select().from(notifications);
    const jobs1 = await sendJobCount();
    expect(rows1).toHaveLength(12 * 3); // inapp + whatsapp + telegram
    expect(jobs1).toBe(12 * 2);

    const again = await runFanout(deps({ batchSize: 5 }), eventId);
    expect(again).toMatchObject({ notified: 0, notifications: 0 });
    expect(await h.db.select().from(notifications)).toHaveLength(rows1.length);
    expect(await sendJobCount()).toBe(jobs1);
    for (const w of await watchRows(l.productId)) expect(w.notifyCount).toBe(1);
  });

  it("a job that dies halfway is completed by its retry without double-notifying", async () => {
    const { l, eventId } = await scenario(25);
    let calls = 0;
    const flaky = deps({
      batchSize: 10,
      enqueueSends: async (items) => {
        if (++calls === 2) throw new Error("redis went away");
        await queues.addSends(items);
      },
    });
    await expect(runFanout(flaky, eventId)).rejects.toThrow("redis went away");
    // Batches 1 and 2 committed; batch 2's sends were never enqueued.
    expect((await watchRows(l.productId)).filter((w) => w.status === "notified")).toHaveLength(20);
    expect(await sendJobCount()).toBe(10 * 2);

    await runFanout(deps({ batchSize: 10 }), eventId);
    const ws = await watchRows(l.productId);
    expect(ws.every((w) => w.status === "notified" && w.notifyCount === 1)).toBe(true);
    expect(await h.db.select().from(notifications)).toHaveLength(25 * 3);
    expect(await sendJobCount()).toBe(25 * 2); // the orphaned batch got its sends
    const [p] = await h.db.select().from(products).where(eq(products.id, l.productId));
    expect(p!.watcherCount).toBe(25);
  });

  it("a watch re-armed after being alerted is not re-notified (or marked) by a re-run of the same event", async () => {
    const { l, eventId, userIds } = await scenario(2);
    await runFanout(deps(), eventId);
    await h.db.update(watches).set({ status: "active" }).where(eq(watches.userId, userIds[0]!));
    const res = await runFanout(deps(), eventId);
    expect(res.notified).toBe(0);
    const [w] = await h.db.select().from(watches).where(and(eq(watches.userId, userIds[0]!), eq(watches.productId, l.productId)));
    expect(w).toMatchObject({ status: "active", notifyCount: 1 });
  });

  it("two events for the same size running concurrently alert each watcher once", async () => {
    const { l, eventId } = await scenario(30);
    const [dup] = await h.db
      .insert(stockEvents)
      .values({ productId: l.productId, variantId: l.sizeIds["UK 9"]!, type: "restock", newPricePaise: 429_900 })
      .returning({ id: stockEvents.id });
    await Promise.all([runFanout(deps({ batchSize: 7 }), eventId), runFanout(deps({ batchSize: 7 }), dup!.id)]);
    const inbox = await h.db.select().from(notifications).where(eq(notifications.channel, "inapp"));
    expect(inbox).toHaveLength(30);
    expect(new Set(inbox.map((n) => n.userId)).size).toBe(30);
    for (const w of await watchRows(l.productId)) expect(w.notifyCount).toBe(1);
  });
});

describe("auto re-arm", () => {
  it("an alerted watch re-arms when its size sells out, and alerts again on a restock after the cooldown", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "demo");
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: false }]);
    const userId = await createUser(h.db);
    await addWatches(h.db, [{ userId, productId: l.productId, variantId: l.sizeIds["UK 9"]! }]);
    const restock = async () => {
      fake.setSize("masala", "UK 9", { inStock: true });
      const [eventId] = await check(fake, l.productId);
      return eventId!;
    };

    expect((await runFanout(deps(), await restock())).notified).toBe(1);
    expect((await watchRows(l.productId))[0]).toMatchObject({ status: "notified", notifyCount: 1 });

    fake.setSize("masala", "UK 9", { inStock: false });
    await check(fake, l.productId);
    expect((await watchRows(l.productId))[0]!.status).toBe("active");

    // Back within the cooldown: no second ping, the watch stays armed.
    const flap = await restock();
    expect((await runFanout(deps(), flap)).notified).toBe(0);
    expect((await watchRows(l.productId))[0]).toMatchObject({ status: "active", notifyCount: 1 });

    await h.db.update(watches).set({ notifiedAt: sql`now() - interval '31 minutes'` }).where(eq(watches.userId, userId));
    expect((await runFanout(deps(), flap)).notified).toBe(1);
    expect((await watchRows(l.productId))[0]).toMatchObject({ status: "notified", notifyCount: 2 });
    const [p] = await h.db.select().from(products).where(eq(products.id, l.productId));
    expect(p!.watcherCount).toBe(1);
  });
});

describe("stale events", () => {
  it("does not announce a size that sold out again before the fanout ran", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "demo");
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: false }]);
    const userId = await createUser(h.db);
    await addWatches(h.db, [{ userId, productId: l.productId, variantId: l.sizeIds["UK 9"]! }]);
    fake.setSize("masala", "UK 9", { inStock: true });
    const [eventId] = await check(fake, l.productId);
    fake.setSize("masala", "UK 9", { inStock: false });
    await check(fake, l.productId);

    const res = await runFanout(deps(), eventId!);
    expect(res).toMatchObject({ status: "skipped", reason: "size is out of stock again" });
    expect(await h.db.select().from(notifications)).toHaveLength(0);
    expect((await watchRows(l.productId))[0]!.status).toBe("active");
  });

  it("ignores non-alerting and unknown events", async () => {
    expect(await runFanout(deps(), 12345)).toMatchObject({ status: "skipped", reason: "event not found" });
  });
});

describe("lock order", () => {
  /** POST /api/watches in the agreed lock order: the listing row first, then its watches. */
  async function rearmLikeWeb(productId: number, rows: { userId: string; variantId: number }[]) {
    await h.db.transaction(async (tx) => {
      await tx.select({ id: products.id }).from(products).where(eq(products.id, productId)).for("update");
      await tx
        .insert(watches)
        .values(rows.map((r) => ({ ...r, productId, status: "active" as const })))
        .onConflictDoUpdate({ target: [watches.userId, watches.variantId], set: { status: "active", updatedAt: sql`now()` } });
      await refreshWatcherCount(tx, productId);
    });
  }

  it("fanouts and concurrent watch re-arms on the same listing never deadlock", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "demo");
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: true }]);
    const variantId = l.sizeIds["UK 9"]!;
    const userIds: string[] = [];
    for (let i = 0; i < 24; i++) userIds.push(await createUser(h.db));
    await addWatches(h.db, userIds.map((userId) => ({ userId, productId: l.productId, variantId })));

    const errors: string[] = [];
    for (let round = 0; round < 4; round++) {
      const [ev] = await h.db
        .insert(stockEvents)
        .values({ productId: l.productId, variantId, type: "restock", newPricePaise: 429_900 })
        .returning({ id: stockEvents.id });
      const rearms = Array.from({ length: 6 }, (_, i) => {
        // Each re-arm touches watches the fanout is walking, in a different order.
        const picked = userIds.filter((_u, j) => (j + i + round) % 3 === 0).reverse();
        return rearmLikeWeb(l.productId, picked.map((userId) => ({ userId, variantId })));
      });
      const results = await Promise.allSettled([runFanout(deps({ batchSize: 4 }), ev!.id), ...rearms]);
      for (const r of results) {
        if (r.status === "rejected") errors.push(String((r.reason as Error).cause ?? r.reason)); // e.g. "deadlock detected"
      }
    }
    expect(errors).toEqual([]);
    // Every alert of every round went out exactly once per user.
    const inbox = await h.db.select().from(notifications).where(eq(notifications.channel, "inapp"));
    expect(new Set(inbox.map((n) => `${n.eventId}:${n.userId}`)).size).toBe(inbox.length);
    const [p] = await h.db.select().from(products).where(eq(products.id, l.productId));
    expect(p!.watcherCount).toBe(userIds.length);
  });
});
