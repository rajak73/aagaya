import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { eq, otpCodes, sessions, sql, users } from "@aagaya/db";
import { OTP_MAX_ATTEMPTS, QUEUES, SESSION_COOKIE } from "@aagaya/shared";
import { POST as logoutRoute } from "@/app/api/auth/logout/route";
import { POST as verifyRoute } from "@/app/api/auth/otp/verify/route";
import { GET as meRoute } from "@/app/api/me/route";
import { deleteSession, getSessionUser, hashOtp, requestOtp, verifyOtp } from "@/server/auth";
import { AppError } from "@/server/errors";
import { getQueue } from "@/server/queues";
import { db, request, resetState } from "./helpers";

const PHONE = "+919812345678";

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof AppError ? e.code : String(e);
  }
}

/** Pretend the latest codes were issued earlier, to get past the resend cooldown. */
const ageCodes = (sec: number) =>
  db().update(otpCodes).set({ createdAt: sql`created_at - make_interval(secs => ${sec})` });

const verify = (code: string, phone = PHONE) => verifyOtp(db(), { phone, code, ip: "1.1.1.1", userAgent: "vitest" });

beforeEach(resetState);
afterEach(() => vi.unstubAllEnvs());

describe("OTP request", () => {
  it("rejects numbers that aren't Indian mobiles", async () => {
    expect(await codeOf(requestOtp(db(), { phone: "12345", ip: null }))).toBe("BAD_REQUEST");
    expect(await codeOf(requestOtp(db(), { phone: "+91 51234 56789", ip: null }))).toBe("BAD_REQUEST");
  });

  it("stores only a hash, queues the code for the worker and echoes it in dev", async () => {
    const res = await requestOtp(db(), { phone: "98123 45678", ip: "1.1.1.1" });
    expect(res).toMatchObject({ ok: true, resendInSec: 30 });
    expect(res.devCode).toMatch(/^\d{6}$/);

    const [row] = await db().select().from(otpCodes);
    expect(row).toMatchObject({ phone: PHONE, codeHash: hashOtp(res.devCode!), attempts: 0, consumedAt: null, ip: "1.1.1.1" });
    expect(row!.codeHash).not.toContain(res.devCode!);
    const ttl = (row!.expiresAt.getTime() - row!.createdAt.getTime()) / 1000;
    expect(ttl).toBeCloseTo(300, 0);

    const [job] = await getQueue(QUEUES.otp).getJobs(["waiting"]);
    expect(job?.data).toEqual({ phone: PHONE, code: res.devCode });
  });

  it("never echoes the code in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = await requestOtp(db(), { phone: PHONE, ip: null });
    expect(res).toEqual({ ok: true, resendInSec: 30 });
  });

  it("enforces a 30s resend cooldown, even for concurrent requests", async () => {
    const results = await Promise.all([1, 2, 3].map(() => codeOf(requestOtp(db(), { phone: PHONE, ip: null }))));
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(results.filter((r) => r === "RATE_LIMITED")).toHaveLength(2);

    const err = await requestOtp(db(), { phone: PHONE, ip: null }).catch((e: AppError) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).retryAfterSec).toBeGreaterThan(0);
    expect((err as AppError).retryAfterSec).toBeLessThanOrEqual(30);

    await ageCodes(31);
    expect(await codeOf(requestOtp(db(), { phone: PHONE, ip: null }))).toBeNull();
  });

  it("allows at most 5 codes per phone per hour", async () => {
    for (let i = 0; i < 5; i++) {
      expect(await codeOf(requestOtp(db(), { phone: PHONE, ip: null }))).toBeNull();
      await ageCodes(31);
    }
    expect(await codeOf(requestOtp(db(), { phone: PHONE, ip: null }))).toBe("RATE_LIMITED");
    // another number is unaffected
    expect(await codeOf(requestOtp(db(), { phone: "+919812345679", ip: null }))).toBeNull();
  });
});

describe("OTP verify", () => {
  it("wrong code -> OTP_INVALID and counts the attempt; too many -> OTP_EXPIRED even for the right code", async () => {
    const { devCode } = await requestOtp(db(), { phone: PHONE, ip: null });
    const wrong = devCode === "000000" ? "111111" : "000000";
    for (let i = 1; i <= OTP_MAX_ATTEMPTS; i++) {
      expect(await codeOf(verify(wrong))).toBe("OTP_INVALID");
      const [row] = await db().select().from(otpCodes);
      expect(row!.attempts).toBe(i);
    }
    expect(await codeOf(verify(devCode!))).toBe("OTP_EXPIRED");
    expect(await db().select().from(users)).toHaveLength(0);
  });

  it("expired code -> OTP_EXPIRED; no code at all -> OTP_EXPIRED", async () => {
    expect(await codeOf(verify("123456"))).toBe("OTP_EXPIRED");
    const { devCode } = await requestOtp(db(), { phone: PHONE, ip: null });
    await db().update(otpCodes).set({ expiresAt: sql`now() - interval '1 second'` });
    expect(await codeOf(verify(devCode!))).toBe("OTP_EXPIRED");
  });

  it("success: creates the user and a session whose id is the token's sha256; codes are single-use", async () => {
    const first = await requestOtp(db(), { phone: PHONE, ip: null });
    await ageCodes(31);
    const second = await requestOtp(db(), { phone: PHONE, ip: null });

    // only the latest code works
    if (first.devCode !== second.devCode) expect(await codeOf(verify(first.devCode!))).toBe("OTP_INVALID");
    const session = await verify(second.devCode!, "09812345678");
    expect(session.user).toMatchObject({ phone: PHONE, isAdmin: false, telegramLinked: false, pushSubscriptions: 0 });
    expect(session.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const [row] = await db().select().from(sessions);
    expect(row!.id).toBe(createHash("sha256").update(session.token).digest("hex"));
    expect(row!.id).not.toBe(session.token);
    expect(row).toMatchObject({ userId: session.user.id, ip: "1.1.1.1", userAgent: "vitest" });
    expect((row!.expiresAt.getTime() - Date.now()) / 86_400_000).toBeCloseTo(30, 0);

    // every outstanding code was consumed, so neither can be replayed
    expect(await codeOf(verify(second.devCode!))).toBe("OTP_EXPIRED");
    expect(await codeOf(verify(first.devCode!))).toBe("OTP_EXPIRED");

    expect(await getSessionUser(db(), session.token)).toMatchObject({ id: session.user.id, phone: PHONE });
    await deleteSession(db(), session.token);
    expect(await getSessionUser(db(), session.token)).toBeNull();
  });

  it("logging in again reuses the user; ADMIN_PHONES get isAdmin", async () => {
    const admin = "+919999999999";
    const { devCode } = await requestOtp(db(), { phone: admin, ip: null });
    const s1 = await verify(devCode!, admin);
    expect(s1.user.isAdmin).toBe(true);

    await ageCodes(31);
    const again = await requestOtp(db(), { phone: admin, ip: null });
    const s2 = await verify(again.devCode!, admin);
    expect(s2.user.id).toBe(s1.user.id);
    expect(await db().select().from(users).where(eq(users.phone, admin))).toHaveLength(1);
  });

  it("ignores garbage and expired session tokens", async () => {
    expect(await getSessionUser(db(), "nope")).toBeNull();
    expect(await getSessionUser(db(), undefined)).toBeNull();
    const { devCode } = await requestOtp(db(), { phone: PHONE, ip: null });
    const s = await verify(devCode!);
    await db().update(sessions).set({ expiresAt: sql`now() - interval '1 second'` });
    expect(await getSessionUser(db(), s.token)).toBeNull();
  });
});

describe("auth routes", () => {
  it("verify sets an httpOnly SameSite=Lax cookie; /api/me reads it; logout clears it", async () => {
    const { devCode } = await requestOtp(db(), { phone: PHONE, ip: null });
    const res = await verifyRoute(request("/api/auth/otp/verify", { method: "POST", body: { phone: PHONE, code: devCode } }), undefined);
    expect(res.status).toBe(200);
    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43};`));
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Path=\//);
    expect(setCookie).not.toMatch(/Secure/i); // not in dev/test
    const token = /=([^;]+);/.exec(setCookie)![1]!;

    const me = await (await meRoute(request("/api/me", { token }), undefined)).json();
    expect(me.user.phone).toBe(PHONE);

    const out = await logoutRoute(request("/api/auth/logout", { method: "POST", token }), undefined);
    expect(await out.json()).toEqual({ ok: true });
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
    expect(await (await meRoute(request("/api/me", { token }), undefined)).json()).toEqual({ user: null });
  });

  it("marks the cookie Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await db().insert(otpCodes).values({ phone: PHONE, codeHash: hashOtp("123456"), expiresAt: new Date(Date.now() + 60_000) });
    const res = await verifyRoute(request("/api/auth/otp/verify", { method: "POST", body: { phone: PHONE, code: "123456" } }), undefined);
    expect(res.headers.get("set-cookie")).toMatch(/Secure/i);
  });

  it("maps OTP errors to 400 ApiError bodies", async () => {
    const res = await verifyRoute(request("/api/auth/otp/verify", { method: "POST", body: { phone: PHONE, code: "123456" } }), undefined);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "OTP_EXPIRED", message: expect.any(String) } });
  });
});
