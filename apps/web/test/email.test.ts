import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql, users } from "@aagaya/db";
import { QUEUES } from "@aagaya/shared";
import { signToken } from "@aagaya/shared/signing";
import { GET as confirmRoute } from "@/app/api/me/email/confirm/route";
import { POST as verifyRoute } from "@/app/api/me/email/verify/route";
import { PATCH as meRoute } from "@/app/api/me/route";
import { EMAIL_VERIFY_PURPOSE, emailConfirmUrl } from "@/server/account";
import { getSessionUser } from "@/server/auth";
import { getQueue } from "@/server/queues";
import { db, makeUser, request, resetState } from "./helpers";

const SECRET = process.env.SESSION_SECRET!;

beforeEach(resetState);
afterEach(() => vi.unstubAllEnvs());

const patchEmail = async (token: string, email: string | null) => {
  const res = await meRoute(request("/api/me", { method: "PATCH", token, body: { email } }), undefined);
  return { status: res.status, body: await res.json() };
};

const confirm = async (url: string) => {
  const res = await confirmRoute(request(url.replace("http://app.test", "")));
  expect(res.status).toBe(302);
  return res.headers.get("location");
};

const row = async (id: string) => (await db().select().from(users).where(eq(users.id, id)))[0]!;
const jobs = () => getQueue(QUEUES.emailVerify).getJobs(["waiting", "delayed", "active"]);

describe("email verification", () => {
  it("a new address starts unconfirmed, gets a 24h signed link, and the link confirms it", async () => {
    const asha = await makeUser("+919800000211");
    const { status, body } = await patchEmail(asha.token, "Asha@Example.com");
    expect(status).toBe(200);
    expect(body.user).toMatchObject({ email: "asha@example.com", emailVerified: false });
    expect(body.devVerifyUrl).toMatch(/^http:\/\/app\.test\/api\/me\/email\/confirm\?token=[\w.%-]+$/);

    const [job] = await jobs();
    expect(job?.data).toEqual({ email: "asha@example.com", url: body.devVerifyUrl });

    expect(await confirm(body.devVerifyUrl)).toBe("/dashboard/settings?email=verified");
    expect((await getSessionUser(db(), asha.token))!.emailVerified).toBe(true);
    // clicking it twice is harmless
    expect(await confirm(body.devVerifyUrl)).toBe("/dashboard/settings?email=verified");

    // same address again (any case): nothing changes, nothing is sent
    const again = await patchEmail(asha.token, "ASHA@example.com");
    expect(again.body.user.emailVerified).toBe(true);
    expect(again.body.devVerifyUrl).toBeUndefined();
    expect(await jobs()).toHaveLength(1);

    // a different address resets verification
    const changed = await patchEmail(asha.token, "asha@work.example");
    expect(changed.body.user).toMatchObject({ email: "asha@work.example", emailVerified: false });
  });

  it("no enumeration: anyone may enter an address; confirming it moves it to the confirmer", async () => {
    const asha = await makeUser("+919800000212");
    const ravi = await makeUser("+919800000213");
    const first = await patchEmail(asha.token, "shared@example.com");
    await confirm(first.body.devVerifyUrl);
    await db().update(users).set({ emailOptIn: true }).where(eq(users.id, asha.id));

    // Ravi can enter Asha's verified address: no "already used" error, Asha untouched
    const second = await patchEmail(ravi.token, "shared@example.com");
    expect(second.status).toBe(200);
    expect(second.body.user).toMatchObject({ email: "shared@example.com", emailVerified: false });
    expect(await row(asha.id)).toMatchObject({ email: "shared@example.com", emailOptIn: true });
    expect((await row(asha.id)).emailVerifiedAt).not.toBeNull();

    // Ravi proves he reads that mailbox: it's his now, and gone from Asha's account
    expect(await confirm(second.body.devVerifyUrl)).toBe("/dashboard/settings?email=verified");
    expect(await row(asha.id)).toMatchObject({ email: null, emailVerifiedAt: null, emailOptIn: false });
    expect((await row(ravi.id)).emailVerifiedAt).not.toBeNull();

    // Asha's old link no longer matches her account
    expect(await confirm(first.body.devVerifyUrl)).toBe("/dashboard/settings?email=invalid");
  });

  it("unconfirmed duplicates are fine until one is confirmed", async () => {
    const a = await makeUser("+919800000214");
    const b = await makeUser("+919800000215");
    const c = await makeUser("+919800000216");
    await patchEmail(a.token, "dup@example.com");
    await patchEmail(b.token, "DUP@example.com");
    const { body } = await patchEmail(c.token, "dup@example.com");
    expect(await confirm(body.devVerifyUrl)).toBe("/dashboard/settings?email=verified");
    expect((await row(a.id)).email).toBeNull();
    expect((await row(b.id)).email).toBeNull();
    expect(await row(c.id)).toMatchObject({ email: "dup@example.com" });
  });

  it("expired, tampered, wrong-purpose or stale links are invalid", async () => {
    const asha = await makeUser("+919800000217");
    await patchEmail(asha.token, "asha@example.com");
    const payload = { u: asha.id, e: "asha@example.com" };
    const link = (token: string) => `/api/me/email/confirm?token=${encodeURIComponent(token)}`;

    expect(await confirm(link(signToken(EMAIL_VERIFY_PURPOSE, payload, -60, SECRET)))).toBe("/dashboard/settings?email=invalid");
    expect(await confirm(link(signToken("telegram-link", payload, 3600, SECRET)))).toBe("/dashboard/settings?email=invalid");
    expect(await confirm(link(signToken(EMAIL_VERIFY_PURPOSE, payload, 3600, "x".repeat(40))))).toBe("/dashboard/settings?email=invalid");
    const good = signToken(EMAIL_VERIFY_PURPOSE, payload, 3600, SECRET);
    expect(await confirm(link(`${good}x`))).toBe("/dashboard/settings?email=invalid");
    expect(await confirm(link(signToken(EMAIL_VERIFY_PURPOSE, { u: "not-a-uuid", e: "a@b.c" }, 3600, SECRET)))).toBe(
      "/dashboard/settings?email=invalid",
    );
    expect(await confirm("/api/me/email/confirm")).toBe("/dashboard/settings?email=invalid");
    expect(await confirm(link("garbage"))).toBe("/dashboard/settings?email=invalid");

    // the address changed after the link was sent
    const stale = emailConfirmUrl(asha.id, "asha@example.com");
    await patchEmail(asha.token, "new@example.com");
    expect(await confirm(stale)).toBe("/dashboard/settings?email=invalid");
    expect((await row(asha.id)).emailVerifiedAt).toBeNull();

    // the 24h expiry is in the token
    const exp = JSON.parse(Buffer.from(new URL(emailConfirmUrl(asha.id, "x@example.com")).searchParams.get("token")!.split(".")[0]!, "base64url").toString()).exp;
    expect(exp - Date.now() / 1000).toBeCloseTo(24 * 3600, -1);
  });

  it("resend: needs an address, 3 per hour per user (the change itself counts), no-op once verified", async () => {
    const asha = await makeUser("+919800000218");
    const send = () => verifyRoute(request("/api/me/email/verify", { method: "POST", token: asha.token }), undefined);
    expect((await send()).status).toBe(400);
    expect((await verifyRoute(request("/api/me/email/verify", { method: "POST" }), undefined)).status).toBe(401);

    await patchEmail(asha.token, "asha@example.com"); // 1
    const r2 = await send(); // 2
    expect(r2.status).toBe(200);
    expect((await r2.json()).devVerifyUrl).toMatch(/confirm\?token=/);
    expect((await send()).status).toBe(200); // 3
    const limited = await send();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(await jobs()).toHaveLength(3);

    // changing the address while limited still saves it (just no email)
    const changed = await patchEmail(asha.token, "other@example.com");
    expect(changed.status).toBe(200);
    expect(changed.body).toEqual({ user: expect.objectContaining({ email: "other@example.com" }) });

    await db().execute(sql`UPDATE users SET email_verified_at = now() WHERE id = ${asha.id}`);
    expect(await (await send()).json()).toEqual({ ok: true });
  });

  it("never echoes the link in production or with dev tools off", async () => {
    const asha = await makeUser("+919800000219");
    vi.stubEnv("DEV_TOOLS", "0");
    expect((await patchEmail(asha.token, "a@example.com")).body.devVerifyUrl).toBeUndefined();
    vi.stubEnv("DEV_TOOLS", "1");
    vi.stubEnv("NODE_ENV", "production");
    const res = await verifyRoute(request("/api/me/email/verify", { method: "POST", token: asha.token }), undefined);
    expect(await res.json()).toEqual({ ok: true });
    expect(await jobs()).toHaveLength(2);
  });
});
