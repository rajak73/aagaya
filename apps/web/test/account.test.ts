import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextResponse } from "next/server";
import {
  clicks,
  eq,
  notifications,
  products,
  pushSubscriptions,
  sessions,
  telegramLinkTokens,
  users,
  waitlistEntries,
  watches,
} from "@aagaya/db";
import { SESSION_COOKIE, WAITLIST_COOKIE } from "@aagaya/shared";
import type { ChannelStatusDTO, UserDTO } from "@/lib/contracts";
import { POST as guestRoute } from "@/app/api/auth/guest/route";
import { POST as verifyRoute } from "@/app/api/auth/otp/verify/route";
import { GET as channelsRoute } from "@/app/api/channels/route";
import { POST as emailVerifyRoute } from "@/app/api/me/email/verify/route";
import { DELETE as deleteMeRoute, GET as meRoute, PATCH as patchMeRoute } from "@/app/api/me/route";
import { POST as pushSubscribeRoute } from "@/app/api/push/subscribe/route";
import { POST as telegramLinkRoute } from "@/app/api/telegram/link/route";
import { POST as watchesRoute } from "@/app/api/watches/route";
import { requestOtp } from "@/server/auth";
import { LIMITS } from "@/server/rate-limit";
import { readWaitlistToken } from "@/server/waitlist";
import { db, makeNotification, makeProduct, makeStore, makeUser, request, resetState, snapshot } from "./helpers";

beforeEach(resetState);
afterEach(() => vi.unstubAllEnvs());

let ipSeq = 0;
const nextIp = () => `10.3.${Math.floor(++ipSeq / 250) % 250}.${(ipSeq % 250) + 1}`;

const sessionCookieOf = (res: Response) => (res as NextResponse).cookies.get(SESSION_COOKIE)?.value ?? null;

async function guest(opts: { token?: string; ip?: string } = {}) {
  const res = await guestRoute(
    request("/api/auth/guest", { method: "POST", token: opts.token, headers: { "x-forwarded-for": opts.ip ?? nextIp() } }),
    undefined,
  );
  return { res, json: (await res.json()) as { user: UserDTO; error?: { code: string; message: string } }, token: sessionCookieOf(res) };
}

const me = async (token?: string) => ((await (await meRoute(request("/api/me", { token }), undefined)).json()) as { user: UserDTO | null }).user;

describe("POST /api/auth/guest", () => {
  it("creates a phone-less guest with a normal session cookie", async () => {
    const { res, json, token } = await guest();
    expect(res.status).toBe(200);
    expect(json.user).toMatchObject({ phone: null, isGuest: true, isAdmin: false, whatsappOptIn: false, emailOptIn: false });
    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43};`));
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(await me(token!)).toEqual(json.user);
    expect(await db().select().from(users)).toHaveLength(1);
    expect(await db().select().from(sessions)).toHaveLength(1);
  });

  it("returns the current user when already logged in (guest or not)", async () => {
    const first = await guest();
    const again = await guest({ token: first.token! });
    expect(again.json.user.id).toBe(first.json.user.id);
    expect(again.token).toBeNull(); // no new cookie
    const real = await makeUser("+919812345678");
    const asReal = await guest({ token: real.token });
    expect(asReal.json.user).toMatchObject({ id: real.id, phone: "+919812345678", isGuest: false });
    expect(await db().select().from(users)).toHaveLength(2);
  });

  it("a dead session cookie gets a fresh guest", async () => {
    const first = await guest();
    await db().delete(sessions);
    const next = await guest({ token: first.token! });
    expect(next.json.user.id).not.toBe(first.json.user.id);
    expect(next.token).not.toBe(first.token);
  });

  it("is rate-limited per client and by a global budget", async () => {
    const ip = "203.0.113.9";
    for (let i = 0; i < LIMITS.guestIp.max; i++) expect((await guest({ ip })).res.status).toBe(200);
    const limited = await guest({ ip });
    expect(limited.res.status).toBe(429);
    expect(limited.res.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(limited.json.error!.message).toMatch(/demo sessions from your network/);

    const saved = { ...LIMITS.guestGlobal };
    Object.assign(LIMITS.guestGlobal, { max: 1, windowSec: 86_400 });
    try {
      expect((await guest()).res.status).toBe(200);
      const flood = await guest();
      expect(flood.res.status).toBe(429);
      expect(flood.json.error!.message).toMatch(/Lots of people/);
    } finally {
      Object.assign(LIMITS.guestGlobal, saved);
    }
    expect(await db().select().from(users)).toHaveLength(LIMITS.guestIp.max + 1);
  });
});

describe("what guests can do", () => {
  async function listings() {
    const myntra = await makeStore({ slug: "myntra", name: "Myntra", adapter: "myntra", domain: "myntra.com" });
    const demo = await makeStore({ slug: "demo", name: "AaGaya Demo Store", adapter: "demo", domain: "demo.test" });
    return {
      real: await makeProduct(myntra, snapshot("12345678", { "UK 8": false })),
      fake: await makeProduct(demo, snapshot("court-classic", { "UK 8": false })),
    };
  }
  const watch = async (token: string, p: Awaited<ReturnType<typeof makeProduct>>) => {
    const res = await watchesRoute(
      request("/api/watches", { method: "POST", token, body: { productId: p.product.id, variantIds: [p.variants["UK 8"]!.id] } }),
      undefined,
    );
    return { status: res.status, json: (await res.json()) as { error?: { code: string; message: string } } };
  };

  it("watch demo listings only, in either launch mode", async () => {
    const { real, fake } = await listings();
    const { token } = await guest();

    expect((await watch(token!, real)).json.error!.code).toBe("WAITLIST_ONLY");
    expect((await watch(token!, fake)).status).toBe(200);

    vi.stubEnv("LAUNCH_MODE", "open");
    const refused = await watch(token!, real);
    expect(refused.status).toBe(403);
    expect(refused.json.error).toEqual({ code: "FORBIDDEN", message: "Log in with your phone number to track real stores" });
    expect((await watch(token!, fake)).status).toBe(200); // idempotent re-post
    // a phone user in open mode is unaffected
    const real_user = await makeUser("+919812345678");
    expect((await watch(real_user.token, real)).status).toBe(200);
    expect(await db().select().from(watches)).toHaveLength(2);
  });

  it("PATCH /api/me: name only", async () => {
    const { token } = await guest();
    const patch = async (body: object) => patchMeRoute(request("/api/me", { method: "PATCH", token: token!, body }), undefined);
    const named = await patch({ name: "Demo Dev" });
    expect(named.status).toBe(200);
    expect((await named.json()).user).toMatchObject({ name: "Demo Dev", isGuest: true });
    for (const body of [{ email: "a@b.co" }, { whatsappOptIn: true }, { emailOptIn: false }, { name: "x", email: null }]) {
      const res = await patch(body);
      expect(res.status, JSON.stringify(body)).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
    }
    expect(await me(token!)).toMatchObject({ name: "Demo Dev", email: null, whatsappOptIn: false });
  });

  it("no Telegram linking or email confirmation; push is fine", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:abc");
    vi.stubEnv("TELEGRAM_BOT_USERNAME", "AaGayaBot");
    const { token } = await guest();
    const tg = await telegramLinkRoute(request("/api/telegram/link", { method: "POST", token: token! }), undefined);
    expect(tg.status).toBe(403);
    expect((await tg.json()).error.message).toMatch(/Log in with your phone number/);
    const mail = await emailVerifyRoute(request("/api/me/email/verify", { method: "POST", token: token! }), undefined);
    expect(mail.status).toBe(403);
    expect(await db().select().from(telegramLinkTokens)).toHaveLength(0);

    const push = await pushSubscribeRoute(
      request("/api/push/subscribe", {
        method: "POST",
        token: token!,
        body: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "p", auth: "a" } },
      }),
      undefined,
    );
    expect(push.status).toBe(200);
  });
});

describe("DELETE /api/me", () => {
  it("needs a session", async () => {
    expect((await deleteMeRoute(request("/api/me", { method: "DELETE" }), undefined)).status).toBe(401);
  });

  it("deletes the account and its data, recounts watchers, clears the cookie", async () => {
    const store = await makeStore();
    const a = await makeProduct(store, snapshot("a", { M: false }));
    const b = await makeProduct(store, snapshot("b", { M: false }));
    const c = await makeProduct(store, snapshot("c", { M: false }));
    const asha = await makeUser("+919812345678");
    const ravi = await makeUser("+919812345679");
    await db()
      .insert(watches)
      .values([
        { userId: asha.id, productId: a.product.id, variantId: a.variants.M!.id, status: "active" },
        { userId: asha.id, productId: b.product.id, variantId: b.variants.M!.id, status: "active" },
        { userId: asha.id, productId: c.product.id, variantId: c.variants.M!.id, status: "paused" },
        { userId: ravi.id, productId: a.product.id, variantId: a.variants.M!.id, status: "active" },
      ]);
    await db().update(products).set({ watcherCount: 2 }).where(eq(products.id, a.product.id));
    await db().update(products).set({ watcherCount: 1 }).where(eq(products.id, b.product.id));
    const n = await makeNotification({ userId: asha.id, productId: a.product.id });
    await makeNotification({ userId: ravi.id });
    await db().insert(pushSubscriptions).values({ userId: asha.id, endpoint: "https://fcm.googleapis.com/x", p256dh: "p", auth: "a" });
    await db().insert(telegramLinkTokens).values({ token: "t1", userId: asha.id, expiresAt: new Date(Date.now() + 60_000) });
    await db().insert(clicks).values({ userId: asha.id, productId: a.product.id, notificationId: n.id, source: "notification" });
    await db().insert(waitlistEntries).values({ phone: asha.phone!, referralCode: "ABCDEFGH" });

    const res = await deleteMeRoute(request("/api/me", { method: "DELETE", token: asha.token }), undefined);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("set-cookie")).toMatch(new RegExp(`^${SESSION_COOKIE}=;.*Max-Age=0`, "i"));

    expect((await db().select().from(users)).map((u) => u.id)).toEqual([ravi.id]);
    expect(await db().select().from(sessions).where(eq(sessions.userId, asha.id))).toHaveLength(0);
    expect(await db().select().from(watches)).toMatchObject([{ userId: ravi.id }]);
    expect(await db().select().from(notifications)).toMatchObject([{ userId: ravi.id }]);
    expect(await db().select().from(pushSubscriptions)).toHaveLength(0);
    expect(await db().select().from(telegramLinkTokens)).toHaveLength(0);
    expect(await db().select().from(clicks)).toMatchObject([{ userId: null, notificationId: null }]);
    // the waitlist entry is separate (it has its own "leave" button)
    expect(await db().select().from(waitlistEntries)).toHaveLength(1);

    const counts = Object.fromEntries((await db().select().from(products)).map((p) => [p.externalId, p.watcherCount]));
    expect(counts).toEqual({ a: 1, b: 0, c: 0 });

    expect(await me(asha.token)).toBeNull();
    expect(await me(ravi.token)).toMatchObject({ id: ravi.id });
  });

  it("works for guests", async () => {
    const { token } = await guest();
    expect((await deleteMeRoute(request("/api/me", { method: "DELETE", token: token! }), undefined)).status).toBe(200);
    expect(await db().select().from(users)).toHaveLength(0);
  });
});

describe("login restores the waitlist spot", () => {
  const PHONE = "+919812345678";
  const login = async () => {
    const { devCode } = await requestOtp(db(), { phone: PHONE, ip: null });
    return verifyRoute(request("/api/auth/otp/verify", { method: "POST", body: { phone: PHONE, code: devCode } }), undefined);
  };

  it("sets the waitlist cookie when that phone is on the list", async () => {
    const [entry] = await db().insert(waitlistEntries).values({ phone: PHONE, referralCode: "ABCDEFGH" }).returning();
    const res = await login();
    expect(res.status).toBe(200);
    expect(sessionCookieOf(res)).toBeTruthy();
    expect(readWaitlistToken((res as NextResponse).cookies.get(WAITLIST_COOKIE)?.value)).toBe(entry!.id);
  });

  it("leaves the waitlist cookie alone otherwise", async () => {
    await db().insert(waitlistEntries).values({ phone: "+919812345670", referralCode: "ABCDEFGH" });
    const res = await login();
    expect(res.status).toBe(200);
    expect((res as NextResponse).cookies.get(WAITLIST_COOKIE)).toBeUndefined();
  });
});

describe("GET /api/channels: otp", () => {
  const status = async () => (await (await channelsRoute(request("/api/channels"), undefined)).json()) as ChannelStatusDTO;

  it("is true only when codes can be delivered: WhatsApp, or dev tools", async () => {
    expect(await status()).toMatchObject({ otp: true, whatsapp: false }); // DEV_TOOLS=1 in tests
    vi.stubEnv("DEV_TOOLS", "0");
    expect((await status()).otp).toBe(false);
    vi.stubEnv("DEV_TOOLS", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect((await status()).otp).toBe(false);
  });
});
