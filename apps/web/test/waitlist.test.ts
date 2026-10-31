import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextResponse } from "next/server";
import { eq, sql, waitlistEntries } from "@aagaya/db";
import { signToken } from "@aagaya/shared/signing";
import { getEnv, WAITLIST_COOKIE, WAITLIST_STORE_OPTIONS } from "@aagaya/shared";
import type { AdminWaitlistDTO, JoinWaitlistResponse, WaitlistMeDTO, WaitlistStatsDTO } from "@/lib/contracts";
import { POST as inviteRoute } from "@/app/api/admin/waitlist/[id]/invite/route";
import { GET as exportRoute } from "@/app/api/admin/waitlist/export/route";
import { GET as adminRoute } from "@/app/api/admin/waitlist/route";
import { GET as claimRoute } from "@/app/api/waitlist/claim/route";
import { DELETE as meDeleteRoute, GET as meGetRoute, PATCH as mePatchRoute } from "@/app/api/waitlist/me/route";
import { POST as joinRoute } from "@/app/api/waitlist/route";
import { GET as statsRoute } from "@/app/api/waitlist/stats/route";
import { LIMITS } from "@/server/rate-limit";
import {
  csvCell,
  getAdminWaitlist,
  getWaitlistEntryDTO,
  getWaitlistStats,
  joinWaitlist,
  newReferralCode,
  parseWantedUrl,
  readWaitlistToken,
  REFERRAL_ALPHABET,
  readWaitlistClaimToken,
  signWaitlistClaimToken,
  signWaitlistToken,
  toCsv,
} from "@/server/waitlist";
import { db, idCtx, makeUser, request, resetState } from "./helpers";

beforeEach(resetState);
afterEach(() => vi.unstubAllEnvs());

const CODE_RE = new RegExp(`^[${REFERRAL_ALPHABET}]{8}$`);

let ipSeq = 0;
/** A fresh client address, so per-client rate limits don't leak between calls. */
const nextIp = () => `10.1.${Math.floor(++ipSeq / 250) % 250}.${(ipSeq % 250) + 1}`;

let phoneSeq = 0;
const nextPhone = () => `+9170000${String(++phoneSeq).padStart(5, "0")}`;

interface CallOpts {
  cookie?: string | null;
  sessionToken?: string;
  ip?: string;
  headers?: Record<string, string>;
}

function cookieHeader(o: CallOpts): Record<string, string> {
  const parts: string[] = [];
  if (o.cookie) parts.push(`${WAITLIST_COOKIE}=${o.cookie}`);
  if (o.sessionToken) parts.push(`aagaya_session=${o.sessionToken}`);
  return parts.length ? { cookie: parts.join("; ") } : {};
}

async function join(body: Record<string, unknown>, o: CallOpts = {}) {
  const res = await joinRoute(
    request("/api/waitlist", {
      method: "POST",
      body,
      headers: { "x-forwarded-for": o.ip ?? nextIp(), ...cookieHeader(o), ...o.headers },
    }),
    undefined,
  );
  return { res, json: (await res.json()) as JoinWaitlistResponse & { error?: { code: string; message: string } }, cookie: cookieOf(res) };
}

const cookieOf = (res: Response) => (res as NextResponse).cookies.get(WAITLIST_COOKIE)?.value ?? null;

async function me(cookie?: string | null) {
  const res = await meGetRoute(request("/api/waitlist/me", { headers: cookieHeader({ cookie }) }), undefined);
  return { res, entry: ((await res.json()) as { entry: WaitlistMeDTO | null }).entry };
}

async function patchMe(body: unknown, cookie?: string | null) {
  const res = await mePatchRoute(request("/api/waitlist/me", { method: "PATCH", body, headers: cookieHeader({ cookie }) }), undefined);
  return { res, json: (await res.json()) as { entry: WaitlistMeDTO; error?: { code: string; message: string } } };
}

const rows = () => db().select().from(waitlistEntries).orderBy(waitlistEntries.id);
const rowById = async (id: number) => (await db().select().from(waitlistEntries).where(eq(waitlistEntries.id, id)))[0]!;
const rowByCode = async (code: string) => (await db().select().from(waitlistEntries).where(eq(waitlistEntries.referralCode, code)))[0]!;

/** WaitlistMeDTO minus privateUrl, whose signed token carries a fresh expiry on every read. */
const stable = (e: WaitlistMeDTO | null) => (e ? { ...e, privateUrl: expect.stringMatching(/\/api\/waitlist\/claim\?k=/) } : e);

/** Direct insert for fixtures (bypasses the API and its limits). */
async function insertEntry(over: Partial<typeof waitlistEntries.$inferInsert> = {}) {
  const [row] = await db()
    .insert(waitlistEntries)
    .values({ phone: nextPhone(), referralCode: newReferralCode(), ...over })
    .returning();
  return row!;
}

const serviceJoin = (body: Record<string, unknown>, cookieEntryId: number | null = null) =>
  joinWaitlist(db(), { body: { phone: nextPhone(), ...body } as never, cookieEntryId, userAgent: null, ip: null });

describe("POST /api/waitlist", () => {
  it("joins, returns the caller's entry and sets a signed, httpOnly, year-long cookie", async () => {
    const { res, json, cookie } = await join(
      { phone: "070000 00301", name: "  Asha ", email: "Asha@Example.com" },
      { headers: { "user-agent": "Mozilla/5.0 test" } },
    );
    expect(res.status).toBe(200);
    expect(json.status).toBe("joined");
    const entry = json.entry!;
    expect(entry).toMatchObject({
      position: 1,
      total: 1,
      isFoundingMember: true,
      referralCount: 0,
      name: "Asha",
      hasEmail: true,
      stores: [],
      soldOutFrequency: null,
      wouldPay: null,
      surveyDone: false,
      basePosition: 1,
      wantedUrl: null,
    });
    expect(entry.referralCode).toMatch(CODE_RE);
    expect(entry.privateUrl).toMatch(/^http:\/\/app\.test\/api\/waitlist\/claim\?k=[\w.%-]+$/);
    expect(readWaitlistClaimToken(new URL(entry.privateUrl).searchParams.get("k"))).toBe(1);
    expect(entry.referralUrl).toBe(`http://app.test/?ref=${entry.referralCode}`);
    expect(new Date(entry.joinedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);

    const [row] = await rows();
    expect(row).toMatchObject({ phone: "+917000000301", email: "asha@example.com", source: "direct", userAgent: "Mozilla/5.0 test" });

    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(new RegExp(`^${WAITLIST_COOKIE}=`));
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Path=\//);
    expect(setCookie).toMatch(/Max-Age=31536000/);
    expect(setCookie).not.toMatch(/Secure/i);
    expect(readWaitlistToken(cookie)).toBe(row!.id);

    // the cookie identifies the entry
    expect((await me(cookie)).entry).toEqual(stable(entry));
  });

  it("marks the cookie Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { res } = await join({ phone: nextPhone() });
    expect(res.headers.get("set-cookie")).toMatch(/Secure/i);
  });

  it("is idempotent per phone and only shows the entry to the browser that owns it", async () => {
    const first = await join({ phone: "+91 70000 00302" });
    const other = await join({ phone: nextPhone() });

    // same number, different formatting, no cookie: nothing about the entry leaks
    const anon = await join({ phone: "917000000302", name: "Mallory" });
    expect(anon.res.status).toBe(200);
    expect(anon.json).toEqual({ status: "already_joined", entry: null });
    expect(anon.cookie).toBeNull();
    expect(anon.res.headers.get("set-cookie")).toBeNull();

    // someone else's cookie: still nothing
    const wrongCookie = await join({ phone: "7000000302" }, { cookie: other.cookie });
    expect(wrongCookie.json).toEqual({ status: "already_joined", entry: null });
    expect(wrongCookie.cookie).toBeNull();

    // a forged cookie: nothing
    const forged = await join({ phone: "7000000302" }, { cookie: `${first.cookie!.split(".")[0]}.AAAA` });
    expect(forged.json.entry).toBeNull();

    // the owner's cookie: the entry, and the cookie is refreshed
    const owner = await join({ phone: "7000000302" }, { cookie: first.cookie });
    expect(owner.json.status).toBe("already_joined");
    expect(owner.json.entry).toMatchObject({ referralCode: first.json.entry!.referralCode, position: 1, total: 2 });
    expect(owner.cookie).toBeTruthy();

    const all = await rows();
    expect(all).toHaveLength(2);
    expect(all[0]!.name).toBeNull(); // Mallory's re-join wrote nothing
  });

  it("concurrent joins with one phone create exactly one entry", async () => {
    const phone = nextPhone();
    const results = await Promise.all(Array.from({ length: 6 }, () => join({ phone })));
    expect(results.every((r) => r.res.status === 200)).toBe(true);
    expect(results.filter((r) => r.json.status === "joined")).toHaveLength(1);
    expect(results.filter((r) => r.json.status === "already_joined" && r.json.entry === null)).toHaveLength(5);
    expect(await rows()).toHaveLength(1);
  });

  it("honeypot: a filled `website` field pretends success and writes nothing", async () => {
    const bot = await join({ phone: nextPhone(), website: "http://spam.example" });
    expect(bot.res.status).toBe(200);
    expect(bot.json).toEqual({ status: "joined", entry: null });
    expect(bot.cookie).toBeNull();
    // even with garbage elsewhere, bots see success
    const bot2 = await join({ phone: "1234567", website: "x" });
    expect(bot2.json).toEqual({ status: "joined", entry: null });
    expect(await rows()).toHaveLength(0);
  });

  it("rejects invalid phone numbers with a friendly message", async () => {
    for (const phone of ["5123456789", "98765", "+1 415 555 0100", "abcdefghij", ""]) {
      const { res, json } = await join({ phone });
      expect(res.status, phone).toBe(400);
      expect(json.error).toEqual({ code: "BAD_REQUEST", message: "Enter a valid 10-digit Indian mobile number" });
    }
    const badEmail = await join({ phone: nextPhone(), email: "not-an-email" });
    expect(badEmail.json.error).toEqual({ code: "BAD_REQUEST", message: "Enter a valid email address" });
    expect(await rows()).toHaveLength(0);
  });

  it("refuses cross-site and non-JSON posts (CSRF)", async () => {
    const cross = await join({ phone: nextPhone() }, { headers: { origin: "https://evil.example" } });
    expect(cross.res.status).toBe(403);
    const res = await joinRoute(
      request("/api/waitlist", { method: "POST", body: "phone=7000000001", headers: { "content-type": "application/x-www-form-urlencoded" } }),
      undefined,
    );
    expect(res.status).toBe(400);
    expect(await rows()).toHaveLength(0);
  });
});

describe("referrals", () => {
  it("credits the referrer; unknown, malformed and self referrals are ignored", async () => {
    const asha = await join({ phone: nextPhone() });
    const code = asha.json.entry!.referralCode;

    const ravi = await join({ phone: nextPhone(), ref: code.toLowerCase(), utm: { source: "whatsapp" } });
    const raviRow = await rowByCode(ravi.json.entry!.referralCode);
    const ashaRow = await rowByCode(code);
    expect(raviRow).toMatchObject({ source: "referral", referredById: ashaRow.id, utm: { source: "whatsapp" } });
    expect(ashaRow.referralCount).toBe(1);

    const unknown = await join({ phone: nextPhone(), ref: "ZZZZZZZZ" });
    expect(await rowByCode(unknown.json.entry!.referralCode)).toMatchObject({ source: "direct", referredById: null });
    const malformed = await join({ phone: nextPhone(), ref: "' OR 1=1 --" });
    expect(await rowByCode(malformed.json.entry!.referralCode)).toMatchObject({ source: "direct", referredById: null });

    // Asha signing up a second number from her own browser with her own link
    const self = await join({ phone: nextPhone(), ref: code }, { cookie: asha.cookie });
    expect(self.json.status).toBe("joined");
    expect(await rowByCode(self.json.entry!.referralCode)).toMatchObject({ source: "direct", referredById: null });

    expect((await rowByCode(code)).referralCount).toBe(1);
    // and the referrer's own view reflects it
    expect((await me(asha.cookie)).entry!.referralCount).toBe(1);
  });

  it("concurrent joins with the same code are all counted", async () => {
    const referrer = await serviceJoin({});
    const code = referrer.response.entry!.referralCode;
    await Promise.all(Array.from({ length: 12 }, () => serviceJoin({ ref: code })));
    const row = await rowByCode(code);
    expect(row.referralCount).toBe(12);
    const [{ n } = { n: 0 }] = await db()
      .select({ n: sql<number>`count(*)::int` })
      .from(waitlistEntries)
      .where(eq(waitlistEntries.referredById, row.id));
    expect(n).toBe(12);
  });

  it("retries on a referral-code collision", async () => {
    const taken = await serviceJoin({});
    const takenCode = taken.response.entry!.referralCode;
    const codes = [takenCode, takenCode, "ABCDEFGH"];
    const out = await joinWaitlist(
      db(),
      { body: { phone: nextPhone() }, cookieEntryId: null, userAgent: null, ip: null },
      { newCode: () => codes.shift()! },
    );
    expect(out.response.status).toBe("joined");
    expect(out.response.entry!.referralCode).toBe("ABCDEFGH");
    expect(await rows()).toHaveLength(2);
  });

  it("generates 8-character codes from the unambiguous alphabet", () => {
    const codes = Array.from({ length: 500 }, newReferralCode);
    for (const c of codes) expect(c).toMatch(CODE_RE);
    expect(codes.join("")).not.toMatch(/[01OIL]/);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe("source, utm and wanted link", () => {
  it("source is the lower-cased utm_source, else direct; 'referral' is reserved", async () => {
    const insta = await serviceJoin({ utm: { source: "  Instagram ", medium: "story", campaign: "  " } });
    expect(await rowById((await rowByCode(insta.response.entry!.referralCode)).id)).toMatchObject({
      source: "instagram",
      utm: { source: "Instagram", medium: "story" },
    });
    const plain = await serviceJoin({});
    expect(await rowByCode(plain.response.entry!.referralCode)).toMatchObject({ source: "direct", utm: {} });
    const fake = await serviceJoin({ utm: { source: "Referral" } });
    expect(await rowByCode(fake.response.entry!.referralCode)).toMatchObject({ source: "direct", utm: { source: "Referral" } });
  });

  it("keeps the wanted link from any store with its host; text without a link is ignored", async () => {
    const cases: [string, string | null, string | null][] = [
      [
        "Check out this product on Myntra! https://www.Myntra.com/sports-shoes/nike/123456/buy?utm=x.",
        "https://www.myntra.com/sports-shoes/nike/123456/buy?utm=x",
        "myntra.com",
      ],
      ["vegnonveg.com/products/air-jordan-1", "https://vegnonveg.com/products/air-jordan-1", "vegnonveg.com"],
      ["https://user:secret@shop.example.in/p/1", "https://shop.example.in/p/1", "shop.example.in"],
      ["just some shoes i want", null, null],
      ["", null, null],
    ];
    for (const [text, url, domain] of cases) {
      expect(parseWantedUrl(text), text).toEqual(url ? { url, domain } : null);
      const out = await serviceJoin({ wantedUrl: text || undefined });
      expect(await rowByCode(out.response.entry!.referralCode), text).toMatchObject({ wantedUrl: url, wantedDomain: domain });
    }
  });
});

describe("position", () => {
  it("ranks by id - 5 x referrals, ties to the lower id, and is unique", async () => {
    vi.stubEnv("WAITLIST_GOAL", "3");
    const e: Awaited<ReturnType<typeof insertEntry>>[] = [];
    for (let i = 0; i < 8; i++) e.push(await insertEntry());
    const pos = async () => {
      const out: number[] = [];
      for (const x of e) out.push((await getWaitlistEntryDTO(db(), x.id))!.position);
      return out;
    };
    expect(await pos()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    // #8 with one referral: score 3, ties with #3 (score 3) and loses on id
    await db().update(waitlistEntries).set({ referralCount: 1 }).where(eq(waitlistEntries.id, e[7]!.id));
    expect(await pos()).toEqual([1, 2, 3, 5, 6, 7, 8, 4]);

    // #7 with two referrals: score -3, jumps to the front; everyone else moves down one
    await db().update(waitlistEntries).set({ referralCount: 2 }).where(eq(waitlistEntries.id, e[6]!.id));
    const p = await pos();
    expect(p).toEqual([2, 3, 4, 6, 7, 8, 1, 5]);
    expect(new Set(p).size).toBe(8);

    const top = (await getWaitlistEntryDTO(db(), e[6]!.id))!;
    expect(top).toMatchObject({ position: 1, basePosition: 7, total: 8, isFoundingMember: true, referralCount: 2 });
    // basePosition is join order alone, whatever the referrals did
    const base: number[] = [];
    for (const x of e) base.push((await getWaitlistEntryDTO(db(), x.id))!.basePosition);
    expect(base).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect((await getWaitlistEntryDTO(db(), e[2]!.id))!.isFoundingMember).toBe(false); // position 4 > goal 3

    // the admin list agrees
    const admin = await getAdminWaitlist(db());
    const byId = new Map(admin.recent.map((r) => [r.id, r.position]));
    expect(e.map((x) => byId.get(x.id))).toEqual(p);
  });
});

describe("GET/PATCH /api/waitlist/me", () => {
  it("GET is null without a cookie and clears a bad one", async () => {
    expect((await me()).entry).toBeNull();
    const bad = await me("garbage.cookie");
    expect(bad.entry).toBeNull();
    expect(bad.res.headers.get("set-cookie")).toMatch(new RegExp(`^${WAITLIST_COOKIE}=;.*Max-Age=0`, "i"));
    // a valid signature for an entry that no longer exists
    const gone = await me(signWaitlistToken(999));
    expect(gone.entry).toBeNull();
  });

  it("PATCH needs the cookie and validates the body", async () => {
    expect((await patchMe({ wouldPay: "yes" })).res.status).toBe(401);
    expect((await patchMe({ wouldPay: "yes" }, "forged.token")).res.status).toBe(401);
    expect((await patchMe({ wouldPay: "yes" }, signWaitlistToken(424242))).res.status).toBe(401);

    const { cookie } = await join({ phone: nextPhone() });
    for (const body of [{}, { wouldPay: "definitely" }, { soldOutFrequency: "never" }, { stores: ["myntra", "flipkart-plus"] }, { email: "nope" }]) {
      const r = await patchMe(body, cookie);
      expect(r.res.status, JSON.stringify(body)).toBe(400);
      expect(r.json.error!.code).toBe("BAD_REQUEST");
    }
  });

  it("saves survey answers; surveyDone once stores, frequency and would-pay are all answered", async () => {
    const { cookie } = await join({ phone: nextPhone() });
    let r = await patchMe({ stores: ["nike", "myntra", "nike"], name: "  Ravi " }, cookie);
    expect(r.res.status).toBe(200);
    expect(r.json.entry).toMatchObject({ stores: ["myntra", "nike"], name: "Ravi", surveyDone: false, hasEmail: false });

    r = await patchMe({ soldOutFrequency: "often" }, cookie);
    expect(r.json.entry).toMatchObject({ soldOutFrequency: "often", stores: ["myntra", "nike"], surveyDone: false });

    r = await patchMe({ wouldPay: "maybe", email: "Ravi@Example.COM" }, cookie);
    expect(r.json.entry).toMatchObject({ wouldPay: "maybe", hasEmail: true, surveyDone: true });

    const [row] = await rows();
    expect(row).toMatchObject({ email: "ravi@example.com", stores: ["myntra", "nike"], soldOutFrequency: "often", wouldPay: "maybe" });

    // null clears name/email; an empty stores list un-completes the survey
    r = await patchMe({ name: null, email: null, stores: [] }, cookie);
    expect(r.json.entry).toMatchObject({ name: null, hasEmail: false, stores: [], surveyDone: false });
    expect((await me(cookie)).entry).toEqual(stable(r.json.entry));
  });

  it("replaces the wanted link (not-live page after joining); junk keeps it, null clears it", async () => {
    const { cookie } = await join({ phone: nextPhone(), wantedUrl: "https://www.myntra.com/123/buy" });
    let r = await patchMe({ wantedUrl: "dekh ye https://www.ajio.com/x/p/469581234_black" }, cookie);
    expect(r.res.status).toBe(200);
    expect(await rows()).toMatchObject([{ wantedUrl: "https://www.ajio.com/x/p/469581234_black", wantedDomain: "ajio.com" }]);

    r = await patchMe({ wantedUrl: "no link here" }, cookie);
    expect(r.res.status).toBe(200);
    expect(await rows()).toMatchObject([{ wantedDomain: "ajio.com" }]);

    expect(r.json.entry.wantedUrl).toBe("https://www.ajio.com/x/p/469581234_black");

    r = await patchMe({ wantedUrl: null }, cookie);
    expect(await rows()).toMatchObject([{ wantedUrl: null, wantedDomain: null }]);
    expect(r.json.entry.wantedUrl).toBeNull();
  });
});

async function claim(k: string | null, ip = nextIp()) {
  const url = k === null ? "/api/waitlist/claim" : `/api/waitlist/claim?k=${encodeURIComponent(k)}`;
  const res = await claimRoute(request(url, { headers: { "x-forwarded-for": ip } }));
  return { status: res.status, location: res.headers.get("location"), cookie: cookieOf(res), res };
}

describe("private link: GET /api/waitlist/claim", () => {
  it("restores the entry's cookie on another device and lands on /waitlist", async () => {
    const owner = await join({ phone: nextPhone(), wantedUrl: "https://www.myntra.com/123456/buy" });
    const k = new URL(owner.json.entry!.privateUrl).searchParams.get("k");
    const r = await claim(k);
    expect(r.status).toBe(302);
    expect(r.location).toBe("/waitlist");
    expect(r.res.headers.get("cache-control")).toBe("no-store");
    expect(r.res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(r.res.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    const restored = (await me(r.cookie)).entry!;
    expect(restored).toMatchObject({
      referralCode: owner.json.entry!.referralCode,
      wantedUrl: "https://www.myntra.com/123456/buy",
    });
    // a device with another entry's cookie switches to the claimed one
    const other = await join({ phone: nextPhone() });
    const switched = await claimRoute(
      request(`/api/waitlist/claim?k=${encodeURIComponent(k!)}`, { headers: { cookie: `${WAITLIST_COOKIE}=${other.cookie}` } }),
    );
    expect(readWaitlistToken(cookieOf(switched))).toBe(readWaitlistToken(owner.cookie));
  });

  it("invalid, expired, wrong-purpose and deleted-entry links land on ?claim=invalid without a cookie", async () => {
    const { cookie, json } = await join({ phone: nextPhone() });
    const id = readWaitlistToken(cookie)!;
    const secret = getEnv().SESSION_SECRET;
    const bad = [
      null,
      "",
      "garbage",
      "//evil.example/x",
      cookie!, // the cookie value is not a claim link
      signToken("waitlist-claim", { id }, -10, secret), // expired
      signToken("waitlist-claim", { id: "1" }, 3600, secret),
      `${signWaitlistClaimToken(id).split(".")[0]}.forged`,
    ];
    for (const k of bad) {
      const r = await claim(k);
      expect(r.status, String(k)).toBe(302);
      expect(r.location, String(k)).toBe("/waitlist?claim=invalid");
      expect(r.cookie, String(k)).toBeNull();
    }
    // a valid link for an entry that has since left the list
    const k = new URL(json.entry!.privateUrl).searchParams.get("k");
    await db().delete(waitlistEntries).where(eq(waitlistEntries.id, id));
    expect((await claim(k)).location).toBe("/waitlist?claim=invalid");
  });

  it("is rate-limited per client (and still just redirects)", async () => {
    const { json } = await join({ phone: nextPhone() });
    const k = new URL(json.entry!.privateUrl).searchParams.get("k");
    const ip = "203.0.113.50";
    for (let i = 0; i < LIMITS.waitlistClaimIp.max; i++) expect((await claim("nope", ip)).status).toBe(302);
    const limited = await claim(k, ip);
    expect(limited.location).toBe("/waitlist?claim=invalid");
    expect(limited.cookie).toBeNull();
    expect((await claim(k)).location).toBe("/waitlist");
  });
});

describe("DELETE /api/waitlist/me", () => {
  const leave = async (cookie?: string | null) => {
    const res = await meDeleteRoute(request("/api/waitlist/me", { method: "DELETE", headers: cookieHeader({ cookie }) }), undefined);
    return { res, json: (await res.json()) as { ok?: true; error?: { code: string; message: string } } };
  };

  it("needs the cookie", async () => {
    expect((await leave()).res.status).toBe(401);
    expect((await leave("forged.token")).res.status).toBe(401);
    expect((await leave(signWaitlistToken(4242))).json.error).toEqual({ code: "UNAUTHORIZED", message: "Join the waitlist first" });
  });

  it("deletes the entry, takes back the referrer's credit and clears the cookie", async () => {
    const asha = await join({ phone: nextPhone() });
    const code = asha.json.entry!.referralCode;
    const raviPhone = nextPhone();
    const ravi = await join({ phone: raviPhone, ref: code });
    const friendOfRavi = await join({ phone: nextPhone(), ref: ravi.json.entry!.referralCode });
    expect((await rowByCode(code)).referralCount).toBe(1);
    await getWaitlistStats(db(), { fresh: true });

    const out = await leave(ravi.cookie);
    expect(out.res.status).toBe(200);
    expect(out.json).toEqual({ ok: true });
    expect(out.res.headers.get("set-cookie")).toMatch(new RegExp(`^${WAITLIST_COOKIE}=;.*Max-Age=0`, "i"));

    expect(await rows()).toHaveLength(2);
    expect((await rowByCode(code)).referralCount).toBe(0);
    // whoever Ravi referred keeps their place and source
    expect(await rowByCode(friendOfRavi.json.entry!.referralCode)).toMatchObject({ referredById: null, source: "referral" });
    expect((await me(ravi.cookie)).entry).toBeNull();
    expect((await getWaitlistStats(db())).total).toBe(2); // cache dropped
    expect((await leave(ravi.cookie)).res.status).toBe(401);

    // the phone can join again from scratch
    const again = await join({ phone: raviPhone });
    expect(again.json.status).toBe("joined");
  });

  it("never takes a referrer below zero", async () => {
    const asha = await join({ phone: nextPhone() });
    const ravi = await join({ phone: nextPhone(), ref: asha.json.entry!.referralCode });
    await db().update(waitlistEntries).set({ referralCount: 0 }).where(eq(waitlistEntries.referralCode, asha.json.entry!.referralCode));
    expect((await leave(ravi.cookie)).res.status).toBe(200);
    expect((await rowByCode(asha.json.entry!.referralCode)).referralCount).toBe(0);
  });
});

describe("GET /api/waitlist/stats", () => {
  it("returns total, goal and founding spots left, cached briefly", async () => {
    vi.stubEnv("WAITLIST_GOAL", "3");
    const get = async () => (await (await statsRoute(request("/api/waitlist/stats"), undefined)).json()) as WaitlistStatsDTO;
    await getWaitlistStats(db(), { fresh: true });
    expect(await get()).toEqual({ total: 0, goal: 3, foundingSpotsLeft: 3 });

    await serviceJoin({}); // a join through the service drops the cache
    expect(await get()).toEqual({ total: 1, goal: 3, foundingSpotsLeft: 2 });

    await insertEntry();
    await insertEntry();
    await insertEntry();
    expect((await get()).total).toBe(1); // cached
    expect(await getWaitlistStats(db(), { fresh: true })).toEqual({ total: 4, goal: 3, foundingSpotsLeft: 0 });
  });
});

describe("rate limits", () => {
  it("limits joins per client (incl. re-joins) and globally", async () => {
    const ip = "203.0.113.7";
    for (let i = 0; i < LIMITS.waitlistJoinIp.max; i++) expect((await join({ phone: nextPhone() }, { ip })).res.status).toBe(200);
    const limited = await join({ phone: nextPhone() }, { ip });
    expect(limited.res.status).toBe(429);
    expect(limited.res.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(limited.json.error!.code).toBe("RATE_LIMITED");
    // other clients are unaffected
    expect((await join({ phone: nextPhone() })).res.status).toBe(200);

    // global budget (a fresh, long window so the test can't straddle a window boundary)
    const saved = { ...LIMITS.waitlistJoinGlobal };
    Object.assign(LIMITS.waitlistJoinGlobal, { max: 2, windowSec: 86_400 });
    try {
      expect((await join({ phone: nextPhone() })).res.status).toBe(200);
      expect((await join({ phone: nextPhone() })).res.status).toBe(200);
      const flood = await join({ phone: nextPhone() });
      expect(flood.res.status).toBe(429);
      expect(flood.json.error!.message).toMatch(/Lots of people/);
      // honeypot hits never touch the shared budget
      expect((await join({ phone: nextPhone(), website: "x" })).res.status).toBe(200);
    } finally {
      Object.assign(LIMITS.waitlistJoinGlobal, saved);
    }
    expect(await rows()).toHaveLength(LIMITS.waitlistJoinIp.max + 3);
  });
});

// ---------------------------------------------------------------- admin

const ADMIN_PHONE = "+919999999999";

/** Start of today's IST calendar day, as an instant. */
function istDayStart(offsetDays = 0): Date {
  const ist = new Date(Date.now() + 5.5 * 3_600_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + offsetDays) - 5.5 * 3_600_000);
}
const istDate = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

describe("admin waitlist", () => {
  async function fixtures() {
    const now = Date.now();
    const todayStart = istDayStart(0);
    const e1 = await insertEntry({
      name: "Asha",
      createdAt: new Date(todayStart.getTime() + 1000),
      source: "direct",
      stores: ["myntra", "nike"],
      soldOutFrequency: "often",
      wouldPay: "yes",
      wantedUrl: "https://www.myntra.com/123456",
      wantedDomain: "myntra.com",
      invitedAt: new Date(),
      referralCount: 2,
    });
    const e2 = await insertEntry({
      createdAt: new Date(todayStart.getTime() + 1000),
      source: "referral",
      referredById: e1.id,
      stores: ["myntra"],
      soldOutFrequency: "always",
      wouldPay: "no",
      wantedDomain: "myntra.com",
      wantedUrl: "https://myntra.com/2",
    });
    // 23:59 IST yesterday: yesterday's bucket, but inside the last 7 days
    const e3 = await insertEntry({
      createdAt: new Date(todayStart.getTime() - 60_000),
      source: "instagram",
      soldOutFrequency: "sometimes",
      wouldPay: "maybe",
      wantedDomain: "vegnonveg.com",
      wantedUrl: "https://vegnonveg.com/products/x",
    });
    const e4 = await insertEntry({
      createdAt: new Date(now - 3 * 86_400_000),
      source: "referral",
      referredById: e1.id,
      soldOutFrequency: "rarely",
      stores: ["ajio", "other"],
    });
    const e5 = await insertEntry({ createdAt: new Date(now - 10 * 86_400_000), source: "instagram" });
    const e6 = await insertEntry({ createdAt: new Date(now - 40 * 86_400_000), source: "direct", soldOutFrequency: "sometimes" });
    return { e1, e2, e3, e4, e5, e6 };
  }

  it("aggregates totals, IST days, sources, referrers, stores, answers and wanted domains", async () => {
    const { e1, e2, e3, e4, e5, e6 } = await fixtures();
    const a: AdminWaitlistDTO = await getAdminWaitlist(db());

    expect(a.goal).toBe(100);
    expect(a.totals).toEqual({ total: 6, today: 2, last7d: 4, viaReferral: 2, invited: 1, surveyed: 2 });

    expect(a.daily).toHaveLength(30);
    expect(a.daily.at(-1)).toEqual({ date: istDate(new Date()), count: 2 });
    expect(a.daily.at(-2)).toEqual({ date: istDate(istDayStart(-1)), count: 1 });
    expect(a.daily[0]!.date).toBe(istDate(istDayStart(-29)));
    const byDate = new Map(a.daily.map((d) => [d.date, d.count]));
    expect(byDate.get(istDate(e4.createdAt))).toBe(1);
    expect(byDate.get(istDate(e5.createdAt))).toBe(1);
    expect(a.daily.reduce((s, d) => s + d.count, 0)).toBe(5); // the 40-day-old entry is out of range
    expect(a.daily.map((d) => d.date)).toEqual([...a.daily.map((d) => d.date)].sort());

    expect(a.sources).toEqual([
      { source: "direct", count: 2 },
      { source: "instagram", count: 2 },
      { source: "referral", count: 2 },
    ]);
    expect(a.topReferrers).toEqual([{ id: e1.id, name: "Asha", phoneMasked: expect.stringMatching(/^\+91 70•••••\d{3}$/), referralCount: 2 }]);

    expect(a.stores).toHaveLength(WAITLIST_STORE_OPTIONS.length);
    expect(a.stores.slice(0, 4)).toEqual([
      { store: "myntra", label: "Myntra", supported: true, count: 2 },
      { store: "ajio", label: "AJIO", supported: true, count: 1 },
      { store: "nike", label: "Nike", supported: false, count: 1 },
      { store: "other", label: "Something else", supported: false, count: 1 },
    ]);
    expect(a.stores.slice(4).every((s) => s.count === 0)).toBe(true);

    expect(a.soldOutFrequency).toEqual([
      { value: "rarely", count: 1 },
      { value: "sometimes", count: 2 },
      { value: "often", count: 1 },
      { value: "always", count: 1 },
    ]);
    expect(a.wouldPay).toEqual([
      { value: "yes", count: 1 },
      { value: "maybe", count: 1 },
      { value: "no", count: 1 },
    ]);
    expect(a.wantedDomains).toEqual([
      { domain: "myntra.com", count: 2 },
      { domain: "vegnonveg.com", count: 1 },
    ]);

    // newest first (same timestamp: higher id first), phones masked, positions computed
    expect(a.recent.map((r) => r.id)).toEqual([e2.id, e1.id, e3.id, e4.id, e5.id, e6.id]);
    expect(a.recent[1]).toMatchObject({
      id: e1.id,
      name: "Asha",
      position: 1,
      source: "direct",
      stores: ["myntra", "nike"],
      soldOutFrequency: "often",
      wouldPay: "yes",
      wantedUrl: "https://www.myntra.com/123456",
      invitedAt: expect.any(String),
    });
    for (const r of a.recent) expect(r.phoneMasked).toMatch(/•••••/);
    expect(JSON.stringify(a)).not.toMatch(/\+917000\d{6}/);
  });

  it("scorecard: counts and ratios over the people who answered", async () => {
    await fixtures();
    let a = await getAdminWaitlist(db());
    const card = (key: string) => a.scorecard.find((s) => s.key === key)!;
    expect(a.scorecard.map((s) => s.key)).toEqual(["signups", "referralShare", "soldOutPain", "wouldPay"]);
    expect(card("signups")).toMatchObject({ kind: "count", target: 100, actual: 6, met: false });
    expect(card("referralShare")).toMatchObject({ kind: "ratio", target: 0.3, met: true });
    expect(card("referralShare").actual).toBeCloseTo(2 / 6);
    // often 1 + always 1 out of 5 answers = exactly the 0.40 target
    expect(card("soldOutPain")).toMatchObject({ kind: "ratio", target: 0.4, actual: 0.4, met: true });
    expect(card("wouldPay").actual).toBeCloseTo(1 / 3);
    expect(card("wouldPay")).toMatchObject({ target: 0.2, met: true });

    vi.stubEnv("WAITLIST_GOAL", "6");
    a = await getAdminWaitlist(db());
    expect(card("signups")).toMatchObject({ target: 6, actual: 6, met: true });
    expect(a.goal).toBe(6);

    // two more "no" answers: 1/5 = 0.2 still meets; a third drops it below
    await insertEntry({ wouldPay: "no" });
    await insertEntry({ wouldPay: "no" });
    a = await getAdminWaitlist(db());
    expect(card("wouldPay")).toMatchObject({ actual: 0.2, met: true });
    await insertEntry({ wouldPay: "no" });
    a = await getAdminWaitlist(db());
    expect(card("wouldPay").actual).toBeCloseTo(1 / 6);
    expect(card("wouldPay").met).toBe(false);
  });

  it("empty list: zero-filled series and zero ratios", async () => {
    const a = await getAdminWaitlist(db());
    expect(a.totals).toEqual({ total: 0, today: 0, last7d: 0, viaReferral: 0, invited: 0, surveyed: 0 });
    expect(a.daily).toHaveLength(30);
    expect(a.daily.every((d) => d.count === 0)).toBe(true);
    expect(a.stores.every((s) => s.count === 0)).toBe(true);
    expect(a.soldOutFrequency.every((s) => s.count === 0)).toBe(true);
    expect(a.scorecard.map((s) => [s.actual, s.met])).toEqual([
      [0, false],
      [0, false],
      [0, false],
      [0, false],
    ]);
    expect(a.recent).toEqual([]);
  });

  it("recent is the newest 100", async () => {
    await db()
      .insert(waitlistEntries)
      .values(Array.from({ length: 105 }, () => ({ phone: nextPhone(), referralCode: newReferralCode() })));
    const a = await getAdminWaitlist(db());
    expect(a.totals.total).toBe(105);
    expect(a.recent).toHaveLength(100);
    expect(a.recent[0]!.id).toBe(105);
    expect(a.recent.at(-1)!.id).toBe(6);
  });

  it("admin routes need an admin session", async () => {
    const admin = await makeUser(ADMIN_PHONE);
    const user = await makeUser("+919812345678");
    const entry = await insertEntry();
    const get = (token?: string) => adminRoute(request("/api/admin/waitlist", { token }), undefined);
    const csv = (token?: string) => exportRoute(request("/api/admin/waitlist/export", { token }), undefined);
    const invite = (token?: string, id: string | number = entry.id) =>
      inviteRoute(request(`/api/admin/waitlist/${id}/invite`, { method: "POST", token }), idCtx(id));

    expect((await get()).status).toBe(401);
    expect((await get(user.token)).status).toBe(403);
    expect((await get(admin.token)).status).toBe(200);
    expect((await csv()).status).toBe(401);
    expect((await csv(user.token)).status).toBe(403);
    expect((await invite()).status).toBe(401);
    expect((await invite(user.token)).status).toBe(403);
    expect((await rowById(entry.id)).invitedAt).toBeNull();

    // live ADMIN_PHONES: removing the number revokes access
    vi.stubEnv("ADMIN_PHONES", "+919000000000");
    expect((await get(admin.token)).status).toBe(403);
  });

  it("invite sets invitedAt once (idempotent) and 404s for unknown entries", async () => {
    const admin = await makeUser(ADMIN_PHONE);
    const entry = await insertEntry();
    const invite = (id: string | number) =>
      inviteRoute(request(`/api/admin/waitlist/${id}/invite`, { method: "POST", token: admin.token }), idCtx(id));

    const res = await invite(entry.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const first = (await rowById(entry.id)).invitedAt;
    expect(first).toBeInstanceOf(Date);

    await new Promise((r) => setTimeout(r, 20));
    expect((await invite(entry.id)).status).toBe(200);
    expect((await rowById(entry.id)).invitedAt).toEqual(first);

    expect((await invite(9999)).status).toBe(404);
    expect((await invite("abc")).status).toBe(404);
    expect((await getAdminWaitlist(db())).totals.invited).toBe(1);
  });
});

describe("CSV export", () => {
  it("escapes cells and neutralises formula injection", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+919812345678")).toBe("'+919812345678");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\tx")).toBe("'\tx");
    expect(csvCell("\rx")).toBe(`"'\rx"`);
    expect(csvCell('=HYPERLINK("http://evil","x")')).toBe(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect(csvCell("Asha, K")).toBe('"Asha, K"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(-5)).toBe("-5"); // numbers are never formulas
    expect(toCsv([["a", "b"], ["1", null]])).toBe("a,b\r\n1,\r\n");
  });

  it("exports every entry with full phone numbers as an attachment", async () => {
    const admin = await makeUser(ADMIN_PHONE);
    const a = await insertEntry({ phone: "+917000000311", name: '=HYPERLINK("http://evil","x")', stores: ["myntra", "ajio"], utm: { source: "ig" } });
    await insertEntry({ phone: "+917000000312", name: "Ravi, K", referredById: a.id, source: "referral", wouldPay: "yes" });
    const res = await exportRoute(request("/api/admin/waitlist/export", { token: admin.token }), undefined);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="aagaya-waitlist-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM for Excel
    const body = new TextDecoder().decode(bytes); // drops the BOM
    expect(body.startsWith("id,position,joined_at,phone,name,email,source,")).toBe(true);
    const lines = body.trimEnd().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain(`,'+917000000311,"'=HYPERLINK(""http://evil"",""x"")",`);
    expect(lines[1]).toContain(",ig,");
    expect(lines[1]).toContain(",myntra;ajio,");
    expect(lines[2]).toContain(`,'+917000000312,"Ravi, K",`);
    expect(lines[2]).toMatch(new RegExp(`,referral,.*,${a.id},0,`));
  });
});
