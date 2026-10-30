import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoProducts, eq, products, pushSubscriptions, sql, stockEvents, users } from "@aagaya/db";
import { jobIds, QUEUES } from "@aagaya/shared";
import { POST as adminCheckRoute } from "@/app/api/admin/products/[id]/check/route";
import { GET as adminStatsRoute } from "@/app/api/admin/stats/route";
import { PATCH as demoPatchRoute } from "@/app/api/demo-store/products/[id]/route";
import { GET as outboxRoute } from "@/app/api/dev/outbox/route";
import { POST as logoutRoute } from "@/app/api/auth/logout/route";
import { PATCH as meRoute } from "@/app/api/me/route";
import { GET as productRoute } from "@/app/api/products/[id]/route";
import { POST as telegramLinkRoute } from "@/app/api/telegram/link/route";
import { subscribePush, unsubscribePush, updateMe } from "@/server/account";
import { getSessionUser, requestOtp } from "@/server/auth";
import { devToolsEnabled } from "@/server/config";
import { getAdminStats } from "@/server/admin";
import { listDemoProducts, mergeSizes, updateDemoProduct } from "@/server/demo-store";
import { AppError } from "@/server/errors";
import { listNotifications, markRead } from "@/server/notifications";
import { getProductPage } from "@/server/products";
import { getQueue } from "@/server/queues";
import { getPublicStats, listSupportedStores } from "@/server/stats";
import { createWatches } from "@/server/watches";
import {
  db,
  idCtx,
  makeNotification,
  makeProduct,
  makeStore,
  makeUser,
  request,
  resetState,
  snapshot,
} from "./helpers";

vi.mock("@aagaya/stores", async () => ({
  ...(await vi.importActual<typeof import("@aagaya/stores")>("@aagaya/stores")),
  KNOWN_STORES: [{ slug: "myntra", name: "Myntra", adapter: "myntra", domain: "myntra.com" }],
}));

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof AppError ? e.code : String(e);
  }
}

beforeEach(resetState);
afterEach(() => vi.unstubAllEnvs());

describe("CSRF and body handling", () => {
  it("rejects form-encoded and cross-site mutations before doing anything", async () => {
    const user = await makeUser();
    const form = await logoutRoute(
      request("/api/auth/logout", { method: "POST", token: user.token, body: "a=1", headers: { "content-type": "application/x-www-form-urlencoded" } }),
      undefined,
    );
    expect(form.status).toBe(400);
    const textPlain = await meRoute(
      request("/api/me", { method: "PATCH", token: user.token, body: '{"name":"x"}', headers: { "content-type": "text/plain" } }),
      undefined,
    );
    expect(textPlain.status).toBe(400);
    const crossSite = await logoutRoute(
      request("/api/auth/logout", { method: "POST", token: user.token, headers: { origin: "https://evil.example" } }),
      undefined,
    );
    expect(crossSite.status).toBe(403);
    const fetchMeta = await logoutRoute(
      request("/api/auth/logout", { method: "POST", token: user.token, headers: { "sec-fetch-site": "cross-site" } }),
      undefined,
    );
    expect(fetchMeta.status).toBe(403);
    // the session survived all of that
    const sameOrigin = await meRoute(
      request("/api/me", { method: "PATCH", token: user.token, body: { name: "Asha" }, headers: { origin: "http://app.test", "sec-fetch-site": "same-origin" } }),
      undefined,
    );
    expect(sameOrigin.status).toBe(200);
    expect((await sameOrigin.json()).user.name).toBe("Asha");
  });

  it("validation errors are 400 BAD_REQUEST with a useful message", async () => {
    const user = await makeUser();
    const res = await meRoute(request("/api/me", { method: "PATCH", token: user.token, body: { email: "nope" } }), undefined);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("BAD_REQUEST");
    expect(body.error.message).toMatch(/email/);
    const broken = await meRoute(request("/api/me", { method: "PATCH", token: user.token, body: "{not json" }), undefined);
    expect(broken.status).toBe(400);
  });
});

describe("product page", () => {
  it("history, watcher counts and restock insight", async () => {
    const store = await makeStore();
    const { product, variants } = await makeProduct(store, snapshot("p", { S: false, M: false }));
    const apply = (sizes: Record<string, boolean>) => makeProduct(store, snapshot("p", sizes));
    await apply({ S: true, M: true }); // two sizes back at the same moment
    await apply({ S: false, M: false });
    await apply({ S: true, M: false });
    const user = await makeUser();
    await createWatches(db(), user, { productId: product.id, variantIds: [variants.M!.id] });

    // spread the restock moments: 10 days ago and now -> one gap of 10 days
    const [firstRestock] = await db().select().from(stockEvents).where(eq(stockEvents.type, "restock")).orderBy(stockEvents.id).limit(1);
    await db()
      .update(stockEvents)
      .set({ createdAt: sql`created_at - interval '10 days'` })
      .where(sql`type = 'restock' AND created_at = (SELECT created_at FROM stock_events WHERE id = ${firstRestock!.id})`);

    const page = (await getProductPage(db(), product.id))!;
    expect(page.restockInsight).toMatchObject({ totalRestocks: 3, avgDaysBetweenRestocks: 10 });
    expect(page.restockInsight.lastRestockAt).toEqual(expect.any(String));
    expect(page.history.length).toBe(5); // 3 restocks + 2 sold_out
    expect(page.history[0]).toMatchObject({ type: "restock", sizeLabel: "S" });
    expect(Object.keys(page.history[0]!).sort()).toEqual(
      ["id", "type", "variantId", "sizeLabel", "oldPricePaise", "newPricePaise", "createdAt"].sort(),
    );
    expect(page.product.watcherCount).toBe(1);
    expect(page.product.variants.find((v) => v.sizeLabel === "M")!.watcherCount).toBe(1);

    const res = await productRoute(request(`/api/products/${product.id}`), idCtx(product.id));
    expect(res.status).toBe(200);
    expect((await res.json()).product.id).toBe(product.id);
    expect((await productRoute(request(`/api/products/999`), idCtx(999))).status).toBe(404);
  });

  it("insight is empty with fewer than two restocks", async () => {
    const store = await makeStore();
    const { product } = await makeProduct(store, snapshot("p", { S: false }));
    expect((await getProductPage(db(), product.id))!.restockInsight).toEqual({
      totalRestocks: 0,
      lastRestockAt: null,
      avgDaysBetweenRestocks: null,
    });
  });
});

describe("notifications", () => {
  it("paginates the in-app inbox by id and counts unread", async () => {
    const alice = await makeUser("+919800000001");
    const bob = await makeUser("+919800000002");
    for (let i = 0; i < 25; i++) await makeNotification({ userId: alice.id, title: `n${i}` });
    await makeNotification({ userId: alice.id, channel: "whatsapp" });
    const bobs = await makeNotification({ userId: bob.id });

    const p1 = await listNotifications(db(), alice, null);
    expect(p1.notifications).toHaveLength(20);
    expect(p1.notifications[0]!.title).toBe("n24");
    expect(p1.unreadCount).toBe(25);
    expect(p1.nextCursor).toBe(p1.notifications[19]!.id);
    expect(p1.notifications[0]!.url).toBeNull(); // no product, no tracking link
    const p2 = await listNotifications(db(), alice, p1.nextCursor);
    expect(p2.notifications.map((n) => n.title)).toEqual(["n4", "n3", "n2", "n1", "n0"]);
    expect(p2.nextCursor).toBeNull();
    expect(p2.notifications.every((n) => n.channel === "inapp")).toBe(true);

    // someone else's id is silently ignored
    expect(await markRead(db(), alice, { ids: [p1.notifications[0]!.id, bobs.id] })).toBe(24);
    expect((await listNotifications(db(), bob, null)).unreadCount).toBe(1);
    expect(await markRead(db(), alice, { all: true })).toBe(0);
  });
});

describe("demo store", () => {
  const seed = () =>
    db()
      .insert(demoProducts)
      .values({
        id: "court-classic",
        title: "Court Classic",
        brand: "Gully Sole",
        imageUrl: "/demo/court-classic.svg",
        colorLabel: "White",
        pricePaise: 429_900,
        mrpPaise: 429_900,
        sizes: [
          { label: "UK 9", inStock: false, qty: 0 },
          { label: "UK 10", inStock: true, qty: 3 },
        ],
      });

  it("lists with absolute URLs", async () => {
    await seed();
    const [p] = await listDemoProducts(db());
    expect(p).toMatchObject({
      id: "court-classic",
      url: "http://demo.test/demo-store/p/court-classic",
      imageUrl: "http://demo.test/demo/court-classic.svg",
    });
  });

  it("merges size toggles by label and refuses sizes the product doesn't have", () => {
    const current = [
      { label: "S", inStock: false, qty: 0 },
      { label: "M", inStock: true, qty: 5 },
    ];
    expect(mergeSizes(current, [{ label: "S", inStock: true }, { label: "M", inStock: false, qty: 9 }])).toEqual([
      { label: "S", inStock: true, qty: 3 },
      { label: "M", inStock: false, qty: 0 },
    ]);
    expect(() => mergeSizes(current, [{ label: "XL", inStock: true, qty: 1 }])).toThrow(AppError);
  });

  it("PATCH rejects unknown labels (400) and oversized input, and changes nothing", async () => {
    await seed();
    const patch = (body: unknown) =>
      demoPatchRoute(request("/api/demo-store/products/court-classic", { method: "PATCH", body }), idCtx("court-classic"));
    const unknown = await patch({ sizes: [{ label: "UK 9", inStock: true }, { label: "UK 99", inStock: true }] });
    expect(unknown.status).toBe(400);
    expect((await unknown.json()).error.message).toMatch(/UK 99/);
    expect((await patch({ sizes: [{ label: "x".repeat(21), inStock: true }] })).status).toBe(400);
    expect((await patch({ sizes: [{ label: "UK 9", inStock: true, qty: 1000 }] })).status).toBe(400);
    expect((await patch({ pricePaise: 10_00_000_01 })).status).toBe(400);
    expect((await patch({ sizes: Array.from({ length: 21 }, () => ({ label: "UK 9", inStock: true })) })).status).toBe(400);
    const [row] = await db().select().from(demoProducts);
    expect(row!.sizes).toEqual([
      { label: "UK 9", inStock: false, qty: 0 },
      { label: "UK 10", inStock: true, qty: 3 },
    ]);
  });

  it("PATCH queues an immediate check when AaGaya tracks the listing", async () => {
    await seed();
    const untracked = await updateDemoProduct(db(), "court-classic", { pricePaise: 399_900 });
    expect(untracked.pricePaise).toBe(399_900);
    expect(await getQueue(QUEUES.check("demo")).getJobs(["waiting", "delayed"])).toHaveLength(0);

    const store = await makeStore({ slug: "demo", adapter: "demo", domain: "demo.test" });
    const { product } = await makeProduct(store, snapshot("court-classic", { "UK 9": false }));
    const res = await demoPatchRoute(
      request("/api/demo-store/products/court-classic", { method: "PATCH", body: { sizes: [{ label: "UK 9", inStock: true }] } }),
      idCtx("court-classic"),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).sizes[0]).toEqual({ label: "UK 9", inStock: true, qty: 3 });
    const job = await getQueue(QUEUES.check("demo")).getJob(jobIds.check(product.id));
    expect(job?.data).toEqual({ productId: product.id, reason: "demo_toggle" });

    expect(await codeOf(updateDemoProduct(db(), "nope", { pricePaise: 1 }))).toBe("NOT_FOUND");
  });
});

describe("account", () => {
  it("PATCH /api/me normalises email and keeps opt-ins consistent", async () => {
    const user = await makeUser();
    expect(await codeOf(updateMe(db(), user, { emailOptIn: true }))).toBe("BAD_REQUEST");
    const { user: updated } = await updateMe(db(), user, { email: " Asha@Example.com ", emailOptIn: true, name: "  " });
    expect(updated).toMatchObject({ email: "asha@example.com", emailVerified: false, emailOptIn: true, name: null });
    const { user: cleared } = await updateMe(db(), updated, { email: null });
    expect(cleared).toMatchObject({ email: null, emailVerified: false, emailOptIn: false });
  });

  it("push: at most 10 browsers per user, oldest evicted; the subscribing one always stays", async () => {
    const user = await makeUser();
    const keys = { p256dh: "BPk", auth: "au" };
    const ep = (i: number) => `https://fcm.googleapis.com/fcm/send/${i}`;
    for (let i = 0; i < 10; i++) {
      await subscribePush(db(), user, { endpoint: ep(i), keys }, null);
      await db().execute(sql`UPDATE push_subscriptions SET created_at = created_at - make_interval(mins => ${100 - i})`);
    }
    // re-subscribing the oldest browser keeps it (and evicts nothing: still 10)
    await subscribePush(db(), user, { endpoint: ep(0), keys }, null);
    expect(await db().select().from(pushSubscriptions)).toHaveLength(10);

    await subscribePush(db(), user, { endpoint: ep(10), keys }, null);
    await subscribePush(db(), user, { endpoint: ep(11), keys }, null);
    const left = (await db().select().from(pushSubscriptions)).map((r) => r.endpoint).sort();
    expect(left).toHaveLength(10);
    expect(left).toContain(ep(11));
    expect(left).toContain(ep(10));
    // ep(0) was oldest by created_at, so it went first, then ep(1)
    expect(left).not.toContain(ep(0));
    expect(left).not.toContain(ep(1));
    expect((await getSessionUser(db(), user.token))!.pushSubscriptions).toBe(10);
  });

  it("push: only real push services; upsert moves the endpoint; unsubscribe touches only your own", async () => {
    const alice = await makeUser("+919800000001");
    const bob = await makeUser("+919800000002");
    const keys = { p256dh: "BPk", auth: "au" };
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://169.254.169.254/latest", "https://evil.example/fcm.googleapis.com"]) {
      expect(await codeOf(subscribePush(db(), alice, { endpoint, keys }, null))).toBe("BAD_REQUEST");
    }
    const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
    await subscribePush(db(), alice, { endpoint, keys }, "ua");
    await subscribePush(db(), alice, { endpoint, keys }, "ua");
    expect(await db().select().from(pushSubscriptions)).toHaveLength(1);

    await unsubscribePush(db(), bob, endpoint);
    expect(await db().select().from(pushSubscriptions)).toHaveLength(1);
    await subscribePush(db(), bob, { endpoint, keys }, "ua");
    const [row] = await db().select().from(pushSubscriptions);
    expect(row!.userId).toBe(bob.id);
    await unsubscribePush(db(), bob, endpoint);
    expect(await db().select().from(pushSubscriptions)).toHaveLength(0);
  });

  it("telegram link is 503 CHANNEL_NOT_CONFIGURED without a bot", async () => {
    const user = await makeUser();
    const res = await telegramLinkRoute(request("/api/telegram/link", { method: "POST", token: user.token }), undefined);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("CHANNEL_NOT_CONFIGURED");
  });

  it("telegram link with a bot: one live t.me token per user", async () => {
    vi.resetModules();
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:abc");
    vi.stubEnv("TELEGRAM_BOT_USERNAME", "@AaGayaBot");
    const { createTelegramLink } = await import("@/server/account");
    const user = await makeUser();
    const a = await createTelegramLink(db(), user);
    const b = await createTelegramLink(db(), user);
    expect(b.url).toMatch(/^https:\/\/t\.me\/AaGayaBot\?start=[A-Za-z0-9_-]{32}$/);
    expect(a.url).not.toBe(b.url);
    const tokens = await db().query.telegramLinkTokens.findMany();
    expect(tokens).toHaveLength(1);
    expect(b.url.endsWith(tokens[0]!.token)).toBe(true);
  });
});

describe("stats, admin, outbox", () => {
  it("public stats and stores", async () => {
    const store = await makeStore();
    await makeStore({ slug: "demo", adapter: "demo", domain: "demo.test", name: "Demo" });
    await makeStore({ slug: "off", domain: "off.example", enabled: false });
    const { product, variants } = await makeProduct(store, snapshot("p", { S: false }));
    await createWatches(db(), await makeUser(), { productId: product.id, variantIds: [variants.S!.id] });
    expect(await getPublicStats(db(), { fresh: true })).toEqual({
      productsTracked: 1,
      activeWatches: 1,
      restocksDetected: 0,
      alertsSent: 0,
    });
    // catalog stores (even before db:seed has run) then the demo store; rows for other stores are hidden
    expect((await listSupportedStores(db())).map((s) => s.slug)).toEqual(["myntra", "demo"]);
  });

  it("admin is decided live by ADMIN_PHONES, never by the stored flag", async () => {
    const admin = await makeUser("+919999999999");
    const flagged = await makeUser("+919800000005");
    await db().update(users).set({ isAdmin: true }).where(eq(users.id, flagged.id));
    expect((await adminStatsRoute(request("/api/admin/stats", { token: flagged.token }), undefined)).status).toBe(403);
    expect((await getSessionUser(db(), flagged.token))!.isAdmin).toBe(false);
    expect((await adminStatsRoute(request("/api/admin/stats", { token: admin.token }), undefined)).status).toBe(200);

    // removing the number revokes access on the very next request
    vi.stubEnv("ADMIN_PHONES", "+919812345678");
    expect((await adminStatsRoute(request("/api/admin/stats", { token: admin.token }), undefined)).status).toBe(403);
    expect((await getSessionUser(db(), admin.token))!.isAdmin).toBe(false);
    vi.stubEnv("ADMIN_PHONES", "98123 45678, +919999999999");
    expect((await getSessionUser(db(), admin.token))!.isAdmin).toBe(true);
    expect((await adminCheckRoute(request("/api/admin/products/1/check", { method: "POST", token: flagged.token }), idCtx(1))).status).toBe(403);
  });

  it("admin stats need an admin and have the contract shape", async () => {
    const user = await makeUser("+919999999999");
    const nobody = await makeUser("+919800000005");
    expect((await adminStatsRoute(request("/api/admin/stats"), undefined)).status).toBe(401);
    expect((await adminStatsRoute(request("/api/admin/stats", { token: nobody.token }), undefined)).status).toBe(403);

    const store = await makeStore();
    const { product, variants } = await makeProduct(store, snapshot("p", { S: false }));
    await createWatches(db(), user, { productId: product.id, variantIds: [variants.S!.id] });
    await db().update(products).set({ consecutiveFailures: 2, lastError: "blocked: 403", status: "blocked" });
    await makeNotification({ userId: user.id, channel: "whatsapp", status: "failed" });

    const res = await adminStatsRoute(request("/api/admin/stats", { token: user.token }), undefined);
    expect(res.status).toBe(200);
    const stats = await getAdminStats(db());
    expect(stats.totals).toMatchObject({ users: 2, productsTracked: 1, activeWatches: 1 });
    expect(stats.checks).toMatchObject({ failing: 1, blocked: 1, notFound: 0 });
    expect(stats.byStore).toEqual([{ slug: "teststore", name: "Test Store", products: 1, watchers: 1, failing: 1 }]);
    expect(stats.byChannel.find((c) => c.channel === "whatsapp")).toEqual({ channel: "whatsapp", sent: 0, failed: 1, pending: 0 });
    expect(stats.byChannel).toHaveLength(5);
    expect(stats.topProducts[0]).toMatchObject({ id: product.id, storeName: "Test Store", watcherCount: 1, restockCount: 0 });
    expect(stats.recentFailures[0]).toMatchObject({ productId: product.id, lastError: "blocked: 403", consecutiveFailures: 2 });
    expect(stats.queues.map((q) => q.name)).toEqual([
      "check-myntra", "check-ajio", "check-shopify", "check-demo", "fanout",
      "send-whatsapp", "send-telegram", "send-email", "send-webpush", "otp", "email-verify",
    ]);
    expect(stats.requestedStores).toEqual([]);
  });

  it("dev outbox lists every channel with the phone, and is 404 in production", async () => {
    const user = await makeUser();
    await makeNotification({ userId: user.id, channel: "whatsapp", provider: "dev" });
    const res = await outboxRoute(request("/api/dev/outbox"), undefined);
    const { items } = await res.json();
    expect(items[0]).toMatchObject({ channel: "whatsapp", userPhone: user.phone, provider: "dev", attempts: 0, error: null });

    vi.stubEnv("NODE_ENV", "production");
    expect((await outboxRoute(request("/api/dev/outbox"), undefined)).status).toBe(404);
  });

  it("dev tools: never in production; else only for a localhost APP_URL or DEV_TOOLS=1", async () => {
    const outbox = async () => (await outboxRoute(request("/api/dev/outbox"), undefined)).status;
    vi.stubEnv("DEV_TOOLS", "");
    expect(devToolsEnabled()).toBe(false); // APP_URL is http://app.test
    expect(await outbox()).toBe(404);
    expect((await requestOtp(db(), { phone: "+919800000201", ip: null })).devCode).toBeUndefined();

    for (const local of ["http://localhost:3000", "http://127.0.0.1:3000"]) {
      vi.stubEnv("APP_URL", local);
      expect(devToolsEnabled()).toBe(true);
    }
    expect(await outbox()).toBe(200);
    vi.stubEnv("APP_URL", "https://aagaya.in");
    expect(devToolsEnabled()).toBe(false);
    vi.stubEnv("DEV_TOOLS", "1");
    expect(devToolsEnabled()).toBe(true);
    expect((await requestOtp(db(), { phone: "+919800000202", ip: null })).devCode).toMatch(/^\d{6}$/);

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    expect(devToolsEnabled()).toBe(false);
    expect(await outbox()).toBe(404);
    expect((await requestOtp(db(), { phone: "+919800000203", ip: null })).devCode).toBeUndefined();
  });
});
