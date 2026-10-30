import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, notifications, type DbHandle } from "@aagaya/db";
import { JOB_OPTIONS, jobIds } from "@aagaya/shared";
import { startWorker, type RunningWorker } from "../src/app";
import { runRecoverySweep } from "../src/jobs/maintenance";
import { ProviderError, type ChannelProvider, type OutgoingAlert } from "../src/providers/types";
import {
  FakeStore,
  clearPrefix,
  createUser,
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

async function pendingRow(channel: "telegram" | "whatsapp", chatId: string) {
  const userId = await createUser(h.db, { telegramChatId: chatId });
  const [n] = await h.db.insert(notifications).values({ userId, channel, title: "Aa gaya!", body: "UK 9 is back" }).returning();
  return n!.id;
}
const row = async (id: number) => (await h.db.select().from(notifications).where(eq(notifications.id, id)))[0]!;

async function start(prefix: string, providers: Partial<Record<"telegram" | "whatsapp", ChannelProvider>>): Promise<RunningWorker> {
  return startWorker({
    db: h.db,
    redis,
    prefix,
    config: testConfig(),
    fetchProduct: new FakeStore().fetch,
    log: memoryLogger(),
    providers,
    features: { scheduler: false, telegramBot: false, maintenance: false, summary: false },
  });
}

describe("send queues", () => {
  it("a per-chat 429 delays only that chat's message; the queue keeps delivering to others", async () => {
    const prefix = uniquePrefix("sendq");
    const sentAt = new Map<string, number>();
    let throttledOnce = false;
    const telegram: ChannelProvider = {
      name: "telegram",
      async send(alert: OutgoingAlert) {
        const chat = alert.recipient.telegramChatId!;
        if (chat === "A" && !throttledOnce) {
          throttledOnce = true;
          throw new ProviderError("telegram 429: retry after 2", { permanent: false, retryAfterMs: 2_000, throttleScope: "recipient" });
        }
        sentAt.set(chat, Date.now());
        return { provider: "telegram", providerMessageId: chat };
      },
    };
    const app = await start(prefix, { telegram });
    try {
      const a = await pendingRow("telegram", "A");
      await app.queues.addSends([{ id: a, channel: "telegram" }]);
      await waitFor(async () => (await app.queues.send.telegram.getJob(jobIds.send(a)))?.isDelayed() ?? false, 5_000, "A delayed");

      const b = await pendingRow("telegram", "B");
      const queuedB = Date.now();
      await app.queues.addSends([{ id: b, channel: "telegram" }]);
      await waitFor(() => sentAt.has("B"), 5_000, "B sent");
      expect(sentAt.get("B")! - queuedB).toBeLessThan(1_000); // not held behind A's 2s throttle

      await waitFor(async () => (await row(a)).status === "sent", 8_000, "A sent after its delay");
      expect(sentAt.get("A")! - queuedB).toBeGreaterThanOrEqual(1_000);
      expect(await row(a)).toMatchObject({ status: "sent", attempts: 2 });
    } finally {
      await app.close();
      await clearPrefix(redis, prefix);
    }
  });

  it("a send that fails its final attempt is marked failed, its job removed, and the sweep leaves it alone", async () => {
    const prefix = uniquePrefix("sendq");
    let calls = 0;
    const whatsapp: ChannelProvider = {
      name: "whatsapp-cloud",
      async send() {
        calls++;
        throw new ProviderError("whatsapp 503", { permanent: false });
      },
    };
    const app = await start(prefix, { whatsapp });
    try {
      const id = await pendingRow("whatsapp", "x");
      // JOB_OPTIONS.send, with a short backoff so the test doesn't wait minutes.
      await app.queues.send.whatsapp.add(
        "send",
        { notificationId: id },
        { ...JOB_OPTIONS.send, attempts: 3, backoff: { type: "fixed", delay: 50 }, jobId: jobIds.send(id) },
      );
      await waitFor(async () => (await row(id)).status !== "pending", 10_000, "row to leave pending");
      expect(await row(id)).toMatchObject({ status: "failed", attempts: 3, error: "whatsapp 503" });
      expect(calls).toBe(3);
      await waitFor(async () => !(await app.queues.send.whatsapp.getJob(jobIds.send(id))), 5_000, "job removed");

      await h.db.update(notifications).set({ createdAt: new Date(Date.now() - 5 * 60_000) }).where(eq(notifications.id, id));
      expect(await runRecoverySweep(h.db, app.queues, memoryLogger())).toEqual({ fanouts: 0, sends: 0 });
    } finally {
      await app.close();
      await clearPrefix(redis, prefix);
    }
  });
});
