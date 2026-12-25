import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, notifications, pushSubscriptions, stockEvents, users, watches, type DbHandle } from "@aagaya/db";
import type { NotificationChannel } from "@aagaya/shared";
import type { ChannelPolicy } from "../src/channels";
import { MAX_DELIVERY_TRIES, runSend } from "../src/jobs/send";
import { ProviderError, type ChannelProvider, type DeliveryResult } from "../src/providers/types";
import { WebPushProvider, type PushSender } from "../src/providers/webpush";
import {
  DEV_CHANNELS,
  FakeStore,
  createListing,
  createStore,
  createUser,
  memoryLogger,
  resetDb,
  testDb,
  type UserOpts,
} from "./helpers";

let h: DbHandle;
beforeAll(() => {
  h = testDb();
});
beforeEach(async () => resetDb(h.db));
afterAll(async () => h.close());

class Stub implements ChannelProvider {
  readonly name = "stub";
  calls = 0;
  constructor(private readonly behave: () => DeliveryResult | Error) {}
  async send(): Promise<DeliveryResult> {
    this.calls++;
    const r = this.behave();
    if (r instanceof Error) throw r;
    return r;
  }
}
const all = (p: ChannelProvider) => ({ whatsapp: p, telegram: p, email: p, webpush: p });

let seq = 0;
async function pending(channel: NotificationChannel = "whatsapp", user: UserOpts = {}) {
  const k = ++seq;
  const userId = await createUser(h.db, { telegramChatId: `55${k}`, email: `u${k}@y.test`, emailOptIn: true, ...user });
  const [n] = await h.db
    .insert(notifications)
    .values({ userId, channel, title: "Aa gaya!", body: "UK 9 is back", url: "http://localhost:3000/r/n/1" })
    .returning();
  return { id: n!.id, userId };
}
const row = async (id: number) => (await h.db.select().from(notifications).where(eq(notifications.id, id)))[0]!;
const send = (p: ChannelProvider, id: number, attempt = 1, maxAttempts = 5, channels: ChannelPolicy = DEV_CHANNELS) =>
  runSend({ db: h.db, providers: all(p), channels, log: memoryLogger() }, { notificationId: id, attempt, maxAttempts });

describe("runSend status handling", () => {
  it("marks a delivered notification sent with the provider's id", async () => {
    const { id } = await pending();
    const out = await send(new Stub(() => ({ provider: "whatsapp-cloud", providerMessageId: "wamid.1" })), id);
    expect(out).toEqual({ status: "sent" });
    expect(await row(id)).toMatchObject({ status: "sent", provider: "whatsapp-cloud", providerMessageId: "wamid.1", attempts: 1, error: null });
    expect((await row(id)).sentAt).toBeInstanceOf(Date);
  });

  it("permanent errors fail immediately without burning retries", async () => {
    const { id } = await pending();
    const out = await send(new Stub(() => new ProviderError("whatsapp 400 #132001: template missing", { permanent: true })), id);
    expect(out).toEqual({ status: "failed" });
    expect(await row(id)).toMatchObject({ status: "failed", attempts: 1, provider: "stub", error: "whatsapp 400 #132001: template missing" });
  });

  it("transient errors are recorded and retried; the final attempt fails the row", async () => {
    const { id } = await pending();
    const flaky = new Stub(() => new ProviderError("whatsapp 503", { permanent: false }));
    const first = await send(flaky, id, 1, 3);
    expect(first.status).toBe("retry");
    expect(await row(id)).toMatchObject({ status: "pending", attempts: 1, error: "whatsapp 503" });

    expect((await send(flaky, id, 2, 3)).status).toBe("retry");
    const last = await send(flaky, id, 3, 3);
    expect(last.status).toBe("retry"); // the job still throws so BullMQ records the failure
    expect(await row(id)).toMatchObject({ status: "failed", attempts: 3 });
  });

  it("unknown exceptions are treated as transient", async () => {
    const { id } = await pending();
    const out = await send(new Stub(() => new Error("socket hang up")), id);
    expect(out.status).toBe("retry");
    expect((await row(id)).status).toBe("pending");
  });

  it("throttling asks to pause the queue and never fails the row, even on the last attempt", async () => {
    const { id } = await pending();
    const out = await send(new Stub(() => new ProviderError("429", { permanent: false, retryAfterMs: 7_000 })), id, 5, 5);
    expect(out).toMatchObject({ status: "retry", retryAfterMs: 7_000 });
    expect((await row(id)).status).toBe("pending");
  });

  it("a duplicate job for an already-sent notification is a no-op", async () => {
    const { id } = await pending();
    const p = new Stub(() => ({ provider: "dev", providerMessageId: null }));
    await send(p, id);
    expect(await send(p, id)).toEqual({ status: "noop" });
    expect(p.calls).toBe(1);
    expect((await row(id)).attempts).toBe(1);
  });

  it("skips users who opted out or unlinked after the fan-out, without calling the provider", async () => {
    const p = new Stub(() => ({ provider: "dev", providerMessageId: null }));
    const a = await pending("whatsapp", { whatsappOptIn: false });
    const b = await pending("email", { emailOptIn: false });
    const c = await pending("telegram", { telegramChatId: null });
    for (const n of [a, b, c]) expect(await send(p, n.id)).toEqual({ status: "skipped" });
    expect(p.calls).toBe(0);
    expect(await row(a.id)).toMatchObject({ status: "skipped", error: "opted out of WhatsApp" });
  });

  it("only emails confirmed addresses", async () => {
    const p = new Stub(() => ({ provider: "resend", providerMessageId: "e1" }));
    const unconfirmed = await pending("email", { emailVerified: false });
    expect(await send(p, unconfirmed.id)).toEqual({ status: "skipped" });
    expect(await row(unconfirmed.id)).toMatchObject({ status: "skipped", error: "email not confirmed" });
    const confirmed = await pending("email");
    expect(await send(p, confirmed.id)).toEqual({ status: "sent" });
    expect(p.calls).toBe(1);
  });

  it("unlinks Telegram when the user blocked the bot", async () => {
    const { id, userId } = await pending("telegram");
    await send(new Stub(() => new ProviderError("telegram 403: blocked", { permanent: true, recipientGone: true })), id);
    const [u] = await h.db.select().from(users).where(eq(users.id, userId));
    expect(u!.telegramChatId).toBeNull();
    expect((await row(id)).status).toBe("failed");
  });
});

describe("WebPushProvider", () => {
  const cfg = { publicKey: "pub", privateKey: "priv", subject: "mailto:t@x.test" };
  const statusError = (statusCode: number) => Object.assign(new Error(`HTTP ${statusCode}`), { statusCode });

  async function userWithSubs(n: number) {
    const userId = await createUser(h.db, { pushEndpoints: n });
    const [notif] = await h.db
      .insert(notifications)
      .values({ userId, channel: "webpush", title: "t", body: "b", url: "http://localhost:3000/r/n/1" })
      .returning();
    return { userId, id: notif!.id };
  }
  const subs = (userId: string) => h.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  const provider = (sender: PushSender) => new WebPushProvider(h.db, cfg, "http://localhost:3000", sender);

  it("transient failures on every browser retry the row without counting against the subscriptions", async () => {
    const { userId, id } = await userWithSubs(2);
    const out = await send(provider(async () => Promise.reject(statusError(503))), id);
    expect(out.status).toBe("retry");
    expect((await subs(userId)).map((s) => s.failureCount)).toEqual([0, 0]);
  });

  it("a subscription rejected 5 times in a row is deleted; a success in between resets the count", async () => {
    const { userId } = await userWithSubs(2);
    const bad = `https://push.test/${userId}/1`;
    let reject = true;
    const p = provider(async (sub) => {
      if (sub.endpoint === bad && reject) throw statusError(403); // e.g. VAPID key mismatch
    });
    const notify = async () => {
      const [n] = await h.db.insert(notifications).values({ userId, channel: "webpush", title: "t", body: "b" }).returning();
      return send(p, n!.id);
    };
    for (let i = 0; i < 4; i++) expect(await notify()).toEqual({ status: "sent" });
    expect((await subs(userId)).map((s) => [s.endpoint, s.failureCount])).toContainEqual([bad, 4]);
    reject = false;
    await notify();
    expect((await subs(userId)).map((s) => [s.endpoint, s.failureCount])).toContainEqual([bad, 0]);
    reject = true;
    for (let i = 0; i < 4; i++) await notify();
    expect((await subs(userId)).map((s) => s.endpoint)).toContain(bad);
    await notify();
    expect((await subs(userId)).map((s) => s.endpoint)).toEqual([`https://push.test/${userId}/0`]);
  });

  it("pushes to at most 5 browsers at once, and reaches all of them", async () => {
    const { userId, id } = await userWithSubs(12);
    let inFlight = 0;
    let peak = 0;
    const reached = new Set<string>();
    const out = await send(
      provider(async (sub) => {
        peak = Math.max(peak, ++inFlight);
        await new Promise((r) => setTimeout(r, 15));
        reached.add(sub.endpoint);
        inFlight--;
      }),
      id,
    );
    expect(out).toEqual({ status: "sent" });
    expect(reached.size).toBe(12);
    expect(peak).toBe(5);
    expect((await row(id)).providerMessageId).toBe("12/12 browsers");
    expect(await subs(userId)).toHaveLength(12);
  });

  it("all subscriptions expired: deleted, and the row fails without retries", async () => {
    const { userId, id } = await userWithSubs(2);
    const out = await send(provider(async () => Promise.reject(statusError(410))), id);
    expect(out).toEqual({ status: "failed" });
    expect(await subs(userId)).toHaveLength(0);
  });

  it("a 400 (bad subscription / VAPID mismatch) is permanent", async () => {
    const { id } = await userWithSubs(1);
    expect(await send(provider(async () => Promise.reject(statusError(400))), id)).toEqual({ status: "failed" });
  });

  it("one browser accepting is enough; network errors don't count as gone", async () => {
    const { userId, id } = await userWithSubs(2);
    let i = 0;
    const out = await send(
      provider(async () => {
        if (i++ === 0) throw new Error("ECONNRESET");
      }),
      id,
    );
    expect(out).toEqual({ status: "sent" });
    expect(await row(id)).toMatchObject({ provider: "webpush", providerMessageId: "1/2 browsers" });
    expect((await subs(userId)).map((s) => s.failureCount)).toEqual([0, 0]);
  });

  it("a user with no subscriptions left is skipped", async () => {
    const { id } = await userWithSubs(0);
    expect(await send(provider(async () => undefined), id)).toEqual({ status: "skipped" });
  });
});

describe("runSend re-checks the alert", () => {
  it("skips alerts that stopped being true by send time, without calling the provider", async () => {
    const fake = new FakeStore();
    const store = await createStore(h.db, "myntra");
    const l = await createListing(h.db, store, fake, "masala", [{ label: "UK 8", inStock: false }, { label: "UK 9", inStock: true }]);
    const alert = async (size: string, o: { maxPricePaise?: number; eventAt?: Date } = {}) => {
      const userId = await createUser(h.db);
      const variantId = l.sizeIds[size]!;
      const [w] = await h.db
        .insert(watches)
        .values({ userId, productId: l.productId, variantId, status: "notified", maxPricePaise: o.maxPricePaise })
        .returning();
      const [ev] = await h.db
        .insert(stockEvents)
        .values({ productId: l.productId, variantId, type: "restock", createdAt: o.eventAt })
        .returning();
      const [n] = await h.db
        .insert(notifications)
        .values({ userId, watchId: w!.id, eventId: ev!.id, productId: l.productId, variantId, channel: "whatsapp", title: "t", body: "b" })
        .returning();
      return n!.id;
    };
    const p = new Stub(() => ({ provider: "stub", providerMessageId: "1" }));
    const cases = [
      [await alert("UK 8"), "size is out of stock again"],
      [await alert("UK 9", { maxPricePaise: 399_900 }), "price is above the target again"],
      [await alert("UK 9", { eventAt: new Date(Date.now() - 25 * 3600_000) }), "alert is too old"],
    ] as const;
    for (const [id, error] of cases) {
      expect(await send(p, id)).toEqual({ status: "skipped" });
      expect(await row(id)).toMatchObject({ status: "skipped", error });
    }
    expect(p.calls).toBe(0);
    expect(await send(p, await alert("UK 9"))).toEqual({ status: "sent" });
  });
});

describe("runSend channel policy (production)", () => {
  const prod = (configured: Partial<ChannelPolicy["configured"]>): ChannelPolicy => ({
    production: true,
    configured: { whatsapp: false, telegram: false, email: false, webpush: false, ...configured },
  });

  async function onListing(adapter: "demo" | "myntra", channel: NotificationChannel) {
    const fake = new FakeStore();
    const k = ++seq;
    const store = await createStore(h.db, adapter, { slug: `${adapter}-${k}`, domain: `${adapter}-${k}.test` });
    const l = await createListing(h.db, store, fake, `l-${k}`, [{ label: "UK 9", inStock: true }]);
    const userId = await createUser(h.db, { telegramChatId: `77${seq}`, pushEndpoints: 1 });
    const [n] = await h.db
      .insert(notifications)
      .values({ userId, productId: l.productId, variantId: l.sizeIds["UK 9"], channel, title: "t", body: "b" })
      .returning();
    return n!.id;
  }

  it("never sends on an unconfigured channel (rows from before it was switched off are skipped)", async () => {
    const p = new Stub(() => ({ provider: "dev", providerMessageId: null }));
    const id = await onListing("myntra", "whatsapp");
    expect(await send(p, id, 1, 5, prod({ telegram: true }))).toEqual({ status: "skipped" });
    expect(await row(id)).toMatchObject({ status: "skipped", error: "whatsapp is not configured" });
    expect(p.calls).toBe(0);
  });

  it("demo-store alerts only go out by web push", async () => {
    const p = new Stub(() => ({ provider: "stub", providerMessageId: "1" }));
    const everything = prod({ whatsapp: true, telegram: true, email: true, webpush: true });
    const tg = await onListing("demo", "telegram");
    expect(await send(p, tg, 1, 5, everything)).toEqual({ status: "skipped" });
    expect((await row(tg)).error).toMatch(/demo store/);
    expect(await send(p, await onListing("demo", "webpush"), 1, 5, everything)).toEqual({ status: "sent" });
    expect(await send(p, await onListing("myntra", "telegram"), 1, 5, everything)).toEqual({ status: "sent" });
    expect(p.calls).toBe(2);
  });
});

describe("runSend throttling", () => {
  it("a recipient-level throttle delays only this job; a provider-level one pauses the queue", async () => {
    const { id } = await pending("telegram");
    const perChat = new Stub(() => new ProviderError("telegram 429", { permanent: false, retryAfterMs: 3_000, throttleScope: "recipient" }));
    expect(await send(perChat, id)).toMatchObject({ status: "retry", retryAfterMs: 3_000, scope: "job" });
    const global = new Stub(() => new ProviderError("telegram 429", { permanent: false, retryAfterMs: 3_000 }));
    expect(await send(global, id)).toMatchObject({ status: "retry", retryAfterMs: 3_000, scope: "queue" });
    expect((await row(id)).status).toBe("pending");
  });

  it("a row throttled over and over is eventually failed instead of staying pending", async () => {
    const { id } = await pending("telegram");
    await h.db.update(notifications).set({ attempts: MAX_DELIVERY_TRIES - 1 }).where(eq(notifications.id, id));
    const out = await send(new Stub(() => new ProviderError("telegram 429", { permanent: false, retryAfterMs: 1_000, throttleScope: "recipient" })), id);
    expect(out.status).toBe("retry"); // the job still throws so BullMQ records the failure
    expect(await row(id)).toMatchObject({ status: "failed", attempts: MAX_DELIVERY_TRIES });
  });
});
