import { Worker } from "bullmq";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, notifications, otpCodes, products, sessions, stockEvents, telegramLinkTokens, users, watches, type DbHandle } from "@aagaya/db";
import { JOB_OPTIONS, jobIds } from "@aagaya/shared";
import { GUEST_IDLE_MS, runHousekeeping, runReconcile, runRecoverySweep } from "../src/jobs/maintenance";
import { Queues } from "../src/queues";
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
  waitFor,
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
  it("deletes idle guest accounts only", async () => {
    const old = at(-GUEST_IDLE_MS - HOUR);
    const [idle, active, fresh, member] = await h.db
      .insert(users)
      .values([{ createdAt: old }, { createdAt: old }, {}, { phone: "+919000000009", createdAt: old }])
      .returning();
    await h.db.insert(sessions).values([
      { id: "idle", userId: idle!.id, expiresAt: at(HOUR), lastSeenAt: old },
      { id: "active", userId: active!.id, expiresAt: at(HOUR), lastSeenAt: at(-HOUR) },
    ]);
    expect((await runHousekeeping(h.db, memoryLogger())).guestUsers).toBe(1);
    const left = (await h.db.select({ id: users.id }).from(users)).map((u) => u.id).sort();
    expect(left).toEqual([active!.id, fresh!.id, member!.id].sort());
  });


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

    expect(await runHousekeeping(h.db, memoryLogger())).toEqual({ otpCodes: 1, sessions: 1, telegramLinkTokens: 1, guestUsers: 0 });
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

describe("recovery sweep vs. jobs that used up their attempts", () => {
  it("re-adds a fanout and a send whose last attempt failed (e.g. the database was down)", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "demo");
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: true }]);
    const [ev] = await h.db
      .insert(stockEvents)
      .values({ productId: l.productId, variantId: l.sizeIds["UK 9"]!, type: "restock", createdAt: at(-20 * 60_000) })
      .returning({ id: stockEvents.id });
    const userId = await createUser(h.db);
    const [n] = await h.db
      .insert(notifications)
      .values({ userId, eventId: ev!.id, channel: "whatsapp", title: "t", body: "b", createdAt: at(-5 * 60_000) })
      .returning({ id: notifications.id });

    // The real job options, on their last attempt.
    await queues.fanout.add("fanout", { eventId: ev!.id }, { ...JOB_OPTIONS.fanout, attempts: 1, jobId: jobIds.fanout(ev!.id) });
    await queues.send.whatsapp.add("send", { notificationId: n!.id }, { ...JOB_OPTIONS.send, attempts: 1, jobId: jobIds.send(n!.id) });
    let failed = 0;
    const down = [queues.fanout.name, queues.send.whatsapp.name].map((name) => {
      const w = new Worker(name, async () => Promise.reject(new Error("connect ECONNREFUSED (database)")), { connection: redis, prefix });
      w.on("failed", () => failed++);
      return w;
    });
    try {
      await waitFor(() => failed === 2, 10_000, "both jobs to fail");
    } finally {
      await Promise.all(down.map((w) => w.close()));
    }
    // removeOnFail: the ids are free again, so the sweep can re-add them.
    expect(await queues.fanout.getJob(jobIds.fanout(ev!.id))).toBeUndefined();
    expect(await queues.send.whatsapp.getJob(jobIds.send(n!.id))).toBeUndefined();

    expect(await runRecoverySweep(h.db, queues, memoryLogger())).toEqual({ fanouts: 1, sends: 1 });
    expect((await queues.fanout.getJobs(["waiting"])).map((j) => j.id)).toEqual([jobIds.fanout(ev!.id)]);
    expect((await queues.send.whatsapp.getJobs(["waiting"])).map((j) => j.id)).toEqual([jobIds.send(n!.id)]);
  });
});

describe("watcher_count reconciliation", () => {
  it("fixes drifted listings and logs it; quiet when nothing drifted", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "demo");
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 9", inStock: false }]);
    const userId = await createUser(h.db);
    await addWatches(h.db, [{ userId, productId: l.productId, variantId: l.sizeIds["UK 9"]! }]);
    const quiet = memoryLogger();
    expect(await runReconcile(h.db, quiet)).toEqual({ fixed: [] });
    expect(quiet.lines).toEqual([]);

    // A writer that forgot refreshWatcherCount.
    await h.db.update(watches).set({ status: "paused" }).where(eq(watches.productId, l.productId));
    const log = memoryLogger();
    expect(await runReconcile(h.db, log)).toEqual({ fixed: [l.productId] });
    expect(log.lines.some((line) => line.includes("reconciled watcher_count on 1 listing(s)"))).toBe(true);
    const [p] = await h.db.select().from(products).where(eq(products.id, l.productId));
    expect(p!.watcherCount).toBe(0);
  });
});
