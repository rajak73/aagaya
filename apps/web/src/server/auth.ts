import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  and,
  desc,
  eq,
  gt,
  isNull,
  lt,
  otpCodes,
  sessions,
  sql,
  users,
  type Database,
  type DbOrTx,
} from "@aagaya/db";
import {
  createLogger,
  getEnv,
  normalizeIndianPhone,
  OTP_MAX_ATTEMPTS,
  OTP_TTL_SEC,
  SESSION_TTL_DAYS,
} from "@aagaya/shared";
import type { OtpRequestResponse, UserDTO } from "@/lib/contracts";
import { exposeDevOtp, isAdminPhone } from "./config";
import { toUserDTO } from "./dto";
import { AppError } from "./errors";
import { enqueueOtp } from "./queues";
import { hitLimit, LIMITS } from "./rate-limit";

const log = createLogger("web:auth");

export const OTP_RESEND_COOLDOWN_SEC = 30;
export const OTP_MAX_PER_PHONE_PER_HOUR = 5;
export const OTP_MAX_PER_PHONE_PER_DAY = 10;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
/**
 * Login codes at rest: HMAC-SHA256 under a key derived from SESSION_SECRET for this purpose only, so the
 * stored value is useless without the secret and can't be confused with another signature.
 */
const otpKey = () => createHmac("sha256", getEnv().SESSION_SECRET).update("aagaya:otp-hash:v1").digest();
export const hashOtp = (code: string) => createHmac("sha256", otpKey()).update(code).digest("hex");
/** The pre-HMAC format, accepted only for codes issued before this release (they expire in OTP_TTL_SEC). */
export const legacyHashOtp = (code: string) => sha256(code + getEnv().SESSION_SECRET);
export const hashSessionToken = (token: string) => sha256(token);

export function normalizePhoneOrThrow(input: string): string {
  const phone = normalizeIndianPhone(input);
  if (!phone) throw new AppError("BAD_REQUEST", "Enter a valid 10-digit Indian mobile number");
  return phone;
}

/** POST /api/auth/otp/request. The per-IP limit is applied by the route before this runs. */
export async function requestOtp(db: Database, input: { phone: string; ip: string | null }): Promise<OtpRequestResponse> {
  const phone = normalizePhoneOrThrow(input.phone);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");

  const row = await db.transaction(async (tx) => {
    // Serialise requests for one phone so the cooldown / hourly cap can't be raced past.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`otp:${phone}`}))`);
    // Ages come from the DB clock, the same clock that stamped created_at.
    const recent = await tx
      .select({ ageSec: sql<number>`extract(epoch from now() - ${otpCodes.createdAt})::float8` })
      .from(otpCodes)
      .where(and(eq(otpCodes.phone, phone), gt(otpCodes.createdAt, sql`now() - interval '24 hours'`)))
      .orderBy(desc(otpCodes.createdAt));
    const lastHour = recent.filter((r) => Number(r.ageSec) < 3600);
    const latestAge = recent.length ? Number(recent[0]!.ageSec) : Infinity;
    if (latestAge < OTP_RESEND_COOLDOWN_SEC) {
      throw new AppError("RATE_LIMITED", "Please wait a few seconds before requesting another code", {
        retryAfterSec: Math.ceil(OTP_RESEND_COOLDOWN_SEC - latestAge),
      });
    }
    if (lastHour.length >= OTP_MAX_PER_PHONE_PER_HOUR) {
      const oldestAge = Number(lastHour[lastHour.length - 1]!.ageSec);
      throw new AppError("RATE_LIMITED", "Too many codes requested for this number, try again later", {
        retryAfterSec: Math.ceil(3600 - oldestAge),
      });
    }
    if (recent.length >= OTP_MAX_PER_PHONE_PER_DAY) {
      const oldestAge = Number(recent[OTP_MAX_PER_PHONE_PER_DAY - 1]!.ageSec);
      throw new AppError("RATE_LIMITED", "Too many codes requested for this number today, try again tomorrow", {
        retryAfterSec: Math.ceil(86_400 - oldestAge),
      });
    }
    // Last, so requests refused above don't eat into the budget everyone shares.
    const budget = await hitLimit(LIMITS.otpGlobal, "all");
    if (budget.exceeded) {
      if (budget.count === LIMITS.otpGlobal.max + 1) {
        log.error("GLOBAL OTP BUDGET EXHAUSTED: refusing all OTP sends for the rest of this window (possible SMS pumping)", {
          limit: LIMITS.otpGlobal.max,
          windowSec: LIMITS.otpGlobal.windowSec,
          ip: input.ip,
        });
      }
      throw new AppError("RATE_LIMITED", "Lots of people are logging in right now, try again in a minute", {
        retryAfterSec: budget.retryAfterSec,
      });
    }
    const [inserted] = await tx
      .insert(otpCodes)
      .values({
        phone,
        codeHash: hashOtp(code),
        expiresAt: sql`now() + make_interval(secs => ${OTP_TTL_SEC})`,
        ip: input.ip,
      })
      .returning({ id: otpCodes.id });
    return inserted!;
  });

  try {
    await enqueueOtp({ phone, code });
  } catch (err) {
    // Undelivered code: drop it so the cooldown doesn't block an immediate retry.
    await db.delete(otpCodes).where(eq(otpCodes.id, row.id)).catch(() => {});
    log.error("could not queue otp", { err });
    throw new AppError("INTERNAL", "Couldn't send the code, please try again");
  }

  return { ok: true, resendInSec: OTP_RESEND_COOLDOWN_SEC, ...(exposeDevOtp() ? { devCode: code } : {}) };
}

export interface NewSession {
  user: UserDTO;
  token: string;
  expiresAt: Date;
}

type VerifyOutcome = { ok: true; userId: string } | { ok: false; code: "OTP_INVALID" | "OTP_EXPIRED" };

/** POST /api/auth/otp/verify. Returns the raw session token for the cookie; only its hash is stored. */
export async function verifyOtp(
  db: Database,
  input: { phone: string; code: string; ip: string | null; userAgent: string | null },
): Promise<NewSession> {
  const phone = normalizePhoneOrThrow(input.phone);
  const submitted = Buffer.from(hashOtp(input.code), "hex");
  const submittedLegacy = Buffer.from(legacyHashOtp(input.code), "hex");

  // Failed attempts must be committed, so the transaction returns an outcome instead of throwing.
  const outcome = await db.transaction(async (tx): Promise<VerifyOutcome> => {
    const [otp] = await tx
      .select({
        id: otpCodes.id,
        codeHash: otpCodes.codeHash,
        attempts: otpCodes.attempts,
        expired: sql<boolean>`${otpCodes.expiresAt} <= now()`,
      })
      .from(otpCodes)
      .where(and(eq(otpCodes.phone, phone), isNull(otpCodes.consumedAt)))
      .orderBy(desc(otpCodes.createdAt), desc(otpCodes.id))
      .limit(1)
      .for("update");
    if (!otp || otp.expired || otp.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, code: "OTP_EXPIRED" };

    const stored = Buffer.from(otp.codeHash, "hex");
    const matches = (h: Buffer) => stored.length === h.length && timingSafeEqual(stored, h);
    if (!(matches(submitted) || matches(submittedLegacy))) {
      await tx.update(otpCodes).set({ attempts: sql`${otpCodes.attempts} + 1` }).where(eq(otpCodes.id, otp.id));
      return { ok: false, code: "OTP_INVALID" };
    }

    // Consume every outstanding code for the number, so an older unexpired one can't be replayed.
    await tx
      .update(otpCodes)
      .set({ consumedAt: sql`now()` })
      .where(and(eq(otpCodes.phone, phone), isNull(otpCodes.consumedAt)));

    // Informational only: authorisation always re-reads ADMIN_PHONES (see toUserDTO).
    const isAdmin = isAdminPhone(phone);
    const [user] = await tx
      .insert(users)
      .values({ phone, isAdmin, lastLoginAt: sql`now()` })
      .onConflictDoUpdate({ target: users.phone, set: { isAdmin, lastLoginAt: sql`now()` } })
      .returning({ id: users.id });
    return { ok: true, userId: user!.id };
  });

  if (!outcome.ok) throw new AppError(outcome.code);
  return createSession(db, { userId: outcome.userId, ip: input.ip, userAgent: input.userAgent });
}

export async function createSession(
  db: Database,
  input: { userId: string; ip: string | null; userAgent: string | null },
): Promise<NewSession> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);
  await db.insert(sessions).values({
    id: hashSessionToken(token),
    userId: input.userId,
    expiresAt,
    ip: input.ip,
    userAgent: input.userAgent,
  });
  // Housekeeping: this user's expired sessions are dead weight.
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, input.userId), lt(sessions.expiresAt, sql`now()`)))
    .catch(() => {});
  const user = await loadUserDTO(db, input.userId);
  if (!user) throw new Error("user vanished while creating a session");
  return { user, token, expiresAt };
}

/**
 * POST /api/auth/guest: a phone-less account for trying the demo store without an OTP (in-app and
 * push alerts only). Rate limits are applied by the route; the worker sweeps idle guests.
 */
export async function createGuestSession(
  db: Database,
  input: { ip: string | null; userAgent: string | null },
): Promise<NewSession> {
  const [user] = await db
    .insert(users)
    .values({ phone: null, whatsappOptIn: false, lastLoginAt: sql`now()` })
    .returning({ id: users.id });
  log.info("guest session created", { userId: user!.id, ip: input.ip });
  return createSession(db, { userId: user!.id, ip: input.ip, userAgent: input.userAgent });
}

// 32 random bytes in base64url. Anything else can't be ours, so skip the DB.
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const TOUCH_AFTER_MS = 15 * 60_000;

// Spelled out: drizzle leaves columns unqualified in single-table selects, which would bind "id" to the subquery.
const pushCount = sql<number>`(SELECT count(*)::int FROM push_subscriptions ps WHERE ps.user_id = "users"."id")`;
// Live, like ADMIN_PHONES: leaving the waitlist ends early access.
const invited = sql<boolean>`EXISTS (SELECT 1 FROM waitlist_entries we WHERE we.phone = "users"."phone" AND we.invited_at IS NOT NULL)`;

/** The user behind a session cookie, or null if the token is unknown or expired. */
export async function getSessionUser(db: Database, token: string | undefined | null): Promise<UserDTO | null> {
  if (!token || !TOKEN_RE.test(token)) return null;
  const id = hashSessionToken(token);
  const [row] = await db
    .select({ user: users, lastSeenAt: sessions.lastSeenAt, pushCount, invited })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, sql`now()`)));
  if (!row) return null;
  if (Date.now() - row.lastSeenAt.getTime() > TOUCH_AFTER_MS) {
    db.update(sessions)
      .set({ lastSeenAt: sql`now()` })
      .where(eq(sessions.id, id))
      .catch((err) => log.warn("session touch failed", { err }));
  }
  return toUserDTO(row.user, row.pushCount, row.invited);
}

export async function deleteSession(db: DbOrTx, token: string | undefined | null): Promise<void> {
  if (!token || !TOKEN_RE.test(token)) return;
  await db.delete(sessions).where(eq(sessions.id, hashSessionToken(token)));
}

export async function loadUserDTO(db: DbOrTx, userId: string): Promise<UserDTO | null> {
  const [row] = await db.select({ user: users, pushCount, invited }).from(users).where(eq(users.id, userId));
  return row ? toUserDTO(row.user, row.pushCount, row.invited) : null;
}
