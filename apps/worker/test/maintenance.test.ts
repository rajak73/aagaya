import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { notifications, otpCodes, sessions, stockEvents, telegramLinkTokens, type DbHandle } from "@aagaya/db";
import { jobIds } from "@aagaya/shared";
import { runHousekeeping, runRecoverySweep } from "../src/jobs/maintenance";
import { Queues } from "../src/queues";
import {
  FakeStore,
  clearPrefix,
  createListing,
  createStore,
  createUser,
  memoryLogger,
  resetDb,
  testDb,
  testRedis,
  uniquePrefix,
} from "./helpers";

let h: DbHandle;
const redis = testRedis();
const prefix = uniquePrefix("maint");
let queues: Queues;

beforeAll(() => {
  h = testDb();
  queues = new Queues(redis, prefix);
});
beforeEach(async () => {
  await resetDb(h.db);
  await clearPrefix(redis, prefix);
});
afterAll(async () => {
  await clearPrefix(redis, prefix);
  await queues.close();
  await redis.quit();
  await h.close();
});

const at = (offsetMs: number) => new Date(Date.now() + offsetMs);
const HOUR = 3_600_000;

describe("housekeeping", () => {
  it("deletes expired sessions, link tokens and day-old OTP codes, and nothing else", async () => {
    const userId = await createUser(h.db);
    await h.db.insert(otpCodes).values([
      { phone: "+919000000001", codeHash: "a", expiresAt: at(-25 * HOUR) },
      { phone: "+919000000001", codeHash: "b", expiresAt: at(-HOUR) }, // kept for rate limiting
      { phone: "+919000000001", codeHash: "c", expiresAt: at(5 * 60_000) },
    ]);
    await h.db.insert(sessions).values([
      { id: "expired", userId, expiresAt: at(-1_000) },
      { id: "live", userId, expiresAt: at(HOUR) },
    ]);
    await h.db.insert(telegramLinkTokens).values([
      { token: "old", userId, expiresAt: at(-1_000) },
      { token: "fresh", userId, expiresAt: at(HOUR) },
    ]);

    expect(await runHousekeeping(h.db, memoryLogger())).toEqual({ otpCodes: 1, sessions: 1, telegramLinkTokens: 1 });
    expect((await h.db.select().from(otpCodes)).map((o) => o.codeHash).sort()).toEqual(["b", "c"]);
    expect((await h.db.select().from(sessions)).map((s) => s.id)).toEqual(["live"]);
    expect((await h.db.select().from(telegramLinkTokens)).map((t) => t.token)).toEqual(["fresh"]);
  });
});

describe("recovery sweep", () => {
  it("re-enqueues fanouts and sends whose enqueue was lost, and is a no-op the second time", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "demo");
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: true }]);
    const variantId = l.sizeIds["UK 9"]!;
    const [lost] = await h.db
      .insert(stockEvents)
      .values([
        { productId: l.productId, variantId, type: "restock", createdAt: at(-5 * 60_000) },
        { productId: l.productId, variantId, type: "restock", createdAt: at(-2 * HOUR) },
        { productId: l.productId, variantId, type: "sold_out", createdAt: at(-5 * 60_000) },
      ])
      .returning({ id: stockEvents.id }); // only the first is a recent alerting event

    const userId = await createUser(h.db);
    const [orphan] = await h.db
      .insert(notifications)
      .values([
        { userId, eventId: lost!.id, channel: "whatsapp", title: "t", body: "b", createdAt: at(-5 * 60_000) },
        { userId, eventId: lost!.id, channel: "telegram", title: "t", body: "b", status: "sent", createdAt: at(-5 * 60_000) },
      ])
      .returning({ id: notifications.id });

    expect(await runRecoverySweep(h.db, queues, memoryLogger())).toEqual({ fanouts: 1, sends: 1 });
    expect((await queues.fanout.getJobs(["waiting"])).map((j) => j.id)).toEqual([jobIds.fanout(lost!.id)]);
    expect((await queues.send.whatsapp.getJobs(["waiting"])).map((j) => j.id)).toEqual([jobIds.send(orphan!.id)]);

    await runRecoverySweep(h.db, queues, memoryLogger());
    expect(await queues.fanout.count()).toBe(1);
    expect(await queues.send.whatsapp.count()).toBe(1);
  });
});
