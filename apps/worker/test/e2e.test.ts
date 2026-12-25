import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, notifications, products, pushSubscriptions, stockEvents, watches, type DbHandle } from "@aagaya/db";
import type { WebPushPayload } from "@aagaya/shared";
import { startWorker } from "../src/app";
import { WebPushProvider } from "../src/providers/webpush";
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
  TEST_LINK_SECRET,
} from "./helpers";
import { signedNotificationPath } from "@aagaya/shared/signing";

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

describe("restock end to end (scheduler → check → fanout → send)", () => {
  it("sold out → in stock alerts every eligible user on every channel, exactly once", async () => {
    const prefix = uniquePrefix("e2e");
    const fake = new FakeStore();
    const store = await createStore(h.db, "myntra", { name: "Myntra" });
    const l = await createListing(h.db, store, fake, "masala", ["UK 8", "UK 9", "UK 10"].map((label) => ({ label, inStock: false })));
    const uk9 = l.sizeIds["UK 9"]!;

    const all = await createUser(h.db, { email: "riya@x.test", emailOptIn: true, telegramChatId: "9001", pushEndpoints: 2, name: "Riya" });
    const capped = await createUser(h.db);
    const tgOnly = await createUser(h.db, { whatsappOptIn: false, telegramChatId: "9002" });
    const otherSize = await createUser(h.db);
    const crowd: string[] = [];
    for (let i = 0; i < 16; i++) crowd.push(await createUser(h.db));
    await addWatches(h.db, [
      { userId: all, productId: l.productId, variantId: uk9 },
      { userId: capped, productId: l.productId, variantId: uk9, maxPricePaise: 300_000 },
      { userId: tgOnly, productId: l.productId, variantId: uk9 },
      { userId: otherSize, productId: l.productId, variantId: l.sizeIds["UK 8"]! },
      ...crowd.map((userId) => ({ userId, productId: l.productId, variantId: uk9 })),
    ]);

    // Web push goes through the real provider (subscription bookkeeping) with a fake transport.
    const pushes: { endpoint: string; payload: WebPushPayload }[] = [];
    const goneEndpoint = `https://push.test/${all}/1`;
    const webpush = new WebPushProvider(
      h.db,
      { publicKey: "pub", privateKey: "priv", subject: "mailto:t@x.test" },
      "http://localhost:3000",
      async (sub, payload) => {
        if (sub.endpoint === goneEndpoint) throw Object.assign(new Error("Gone"), { statusCode: 410 });
        pushes.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
      },
    );

    const log = memoryLogger();
    fake.calls.clear();
    const app = await startWorker({
      db: h.db,
      redis,
      prefix,
      config: testConfig(),
      fetchProduct: fake.fetch,
      log,
      providers: { webpush },
      features: { telegramBot: false, maintenance: false, summary: false },
      schedulerIntervalMs: 100,
      fanoutBatchSize: 5,
    });
    try {
      fake.setSize("masala", "UK 9", { inStock: true });
      await makeDue(h.db);

      const eligible = 2 + crowd.length; // all, tgOnly, crowd
      await waitFor(
        async () => {
          const rows = await h.db.select().from(notifications);
          return rows.length > 0 && rows.every((r) => r.status !== "pending") && rows.filter((r) => r.channel === "inapp").length === eligible;
        },
        20_000,
        "all notifications delivered",
      );

      expect(fake.calls.get("masala")).toBe(1);
      const events = await h.db.select().from(stockEvents).where(eq(stockEvents.productId, l.productId));
      expect(events.map((e) => [e.type, e.variantId])).toEqual([["restock", uk9]]);

      const rows = await h.db.select().from(notifications);
      const channelsOf = (u: string) => rows.filter((r) => r.userId === u).map((r) => r.channel).sort();
      expect(channelsOf(all)).toEqual(["email", "inapp", "telegram", "webpush", "whatsapp"]);
      expect(channelsOf(tgOnly)).toEqual(["inapp", "telegram"]);
      for (const u of crowd) expect(channelsOf(u)).toEqual(["inapp", "whatsapp"]);
      expect(channelsOf(capped)).toEqual([]);
      expect(channelsOf(otherSize)).toEqual([]);
      expect(rows).toHaveLength(5 + 2 + crowd.length * 2);

      // Unconfigured channels land in the dev outbox; web push went through its provider.
      for (const r of rows) {
        expect(r.status).toBe("sent");
        expect(r.sentAt).toBeInstanceOf(Date);
        expect(r.url).toBe(`http://localhost:3000${signedNotificationPath(r.id, TEST_LINK_SECRET)}`);
        const provider = { inapp: "inapp", webpush: "webpush" }[r.channel as string] ?? "dev";
        expect(r.provider).toBe(provider);
      }
      expect(log.lines.some((line) => line.includes("[dev outbox] whatsapp → +91") && line.includes("Aa gaya! UK 9 is back 🎉"))).toBe(true);

      const pushRow = rows.find((r) => r.channel === "webpush")!;
      expect(pushRow.providerMessageId).toBe("1/2 browsers");
      expect(pushes).toHaveLength(1);
      expect(pushes[0]!.payload).toMatchObject({
        title: "Aa gaya! UK 9 is back 🎉",
        url: `http://localhost:3000${signedNotificationPath(pushRow.id, TEST_LINK_SECRET)}`,
        image: "https://cdn.store.test/masala.jpg",
        tag: `aagaya-size-${uk9}`,
      });
      const subs = await h.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, all));
      expect(subs.map((s) => s.endpoint)).toEqual([`https://push.test/${all}/0`]); // the 410 one is gone

      const ws = await h.db.select().from(watches).where(eq(watches.productId, l.productId));
      const status = Object.fromEntries(ws.map((w) => [w.userId, w.status]));
      expect(status[all]).toBe("notified");
      expect(status[tgOnly]).toBe("notified");
      expect(status[capped]).toBe("active");
      expect(status[otherSize]).toBe("active");
      expect(crowd.every((u) => status[u] === "notified")).toBe(true);
      const [p] = await h.db.select().from(products).where(eq(products.id, l.productId));
      expect(p!.watcherCount).toBe(ws.length); // alerted watches keep the listing polled

      // Next cycle: nothing changed, nothing new is sent.
      await makeDue(h.db);
      await waitFor(() => fake.calls.get("masala") === 2, 10_000, "second check");
      await new Promise((r) => setTimeout(r, 300));
      expect(await h.db.select().from(notifications)).toHaveLength(rows.length);
    } finally {
      await app.close();
      await clearPrefix(redis, prefix);
    }
  });
});

describe("production channel hygiene end to end", () => {
  it("only configured channels get rows, nothing goes to the dev outbox, and no recipient details are logged", async () => {
    const prefix = uniquePrefix("e2e-prod");
    const fake = new FakeStore();
    const store = await createStore(h.db, "myntra", { name: "Myntra" });
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: false }]);
    const userId = await createUser(h.db, {
      phone: "+919812345678",
      email: "riya@x.test",
      emailOptIn: true,
      telegramChatId: "9001",
      pushEndpoints: 1,
    });
    await addWatches(h.db, [{ userId, productId: l.productId, variantId: l.sizeIds["UK 9"]! }]);

    const pushes: string[] = [];
    const webpush = new WebPushProvider(h.db, { publicKey: "pub", privateKey: "priv", subject: "mailto:t@x.test" }, "https://aagaya.in", async (sub) => {
      pushes.push(sub.endpoint);
    });
    const log = memoryLogger();
    const app = await startWorker({
      db: h.db,
      redis,
      prefix,
      config: testConfig({ production: true, appUrl: "https://aagaya.in" }),
      fetchProduct: fake.fetch,
      log,
      providers: { webpush }, // the only "configured" channel
      features: { telegramBot: false, maintenance: false, summary: false },
      schedulerIntervalMs: 100,
    });
    try {
      fake.setSize("masala", "UK 9", { inStock: true });
      await makeDue(h.db);
      await waitFor(async () => (await h.db.select().from(notifications)).some((r) => r.channel === "webpush" && r.status === "sent"), 15_000, "web push sent");
      await new Promise((r) => setTimeout(r, 300));
      const rows = await h.db.select().from(notifications);
      expect(rows.map((r) => [r.channel, r.status, r.provider]).sort()).toEqual([
        ["inapp", "sent", "inapp"],
        ["webpush", "sent", "webpush"],
      ]);
      expect(pushes).toHaveLength(1);
      const logged = log.lines.join("\n");
      expect(logged).not.toContain("[dev outbox]");
      expect(logged).not.toMatch(/9812345678|riya@x\.test|9001/);
    } finally {
      await app.close();
      await clearPrefix(redis, prefix);
    }
  });
});

