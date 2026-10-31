import { randomBytes } from "node:crypto";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  notInArray,
  products,
  pushSubscriptions,
  refreshWatcherCount,
  sql,
  telegramLinkTokens,
  users,
  watches,
  type Database,
} from "@aagaya/db";
import { createLogger, getEnv, JOB_OPTIONS, QUEUES, TELEGRAM_LINK_TTL_SEC, type EmailVerifyJobData } from "@aagaya/shared";
import { signToken, verifyToken } from "@aagaya/shared/signing";
import type { EmailVerifyResponse, PushSubscribeBody, UpdateMeBody, UserDTO } from "@/lib/contracts";
import { loadUserDTO } from "./auth";
import { appUrl, exposeDevEmailLink, telegramBotUsername } from "./config";
import { AppError, isAppError, isUniqueViolation } from "./errors";
import { getQueue } from "./queues";
import { LIMITS, rateLimit } from "./rate-limit";

const log = createLogger("web:account");

async function reloadUser(db: Database, userId: string): Promise<UserDTO> {
  const user = await loadUserDTO(db, userId);
  if (!user) throw new AppError("UNAUTHORIZED");
  return user;
}

const normalizeEmail = (e: string | null | undefined) => e?.trim().toLowerCase() || null;

/** Shown when a guest (demo) account tries something that needs a phone login. */
export const GUEST_ALERTS_MESSAGE = "Log in with your phone number to set up WhatsApp, Telegram and email alerts";

/**
 * PATCH /api/me. A new email address starts unconfirmed and gets a confirmation link. Guests may
 * only change their name.
 */
export async function updateMe(
  db: Database,
  user: UserDTO,
  body: UpdateMeBody,
): Promise<{ user: UserDTO; devVerifyUrl?: string }> {
  if (user.isGuest && (body.email !== undefined || body.whatsappOptIn !== undefined || body.emailOptIn !== undefined)) {
    throw new AppError("FORBIDDEN", GUEST_ALERTS_MESSAGE);
  }
  const set: Partial<typeof users.$inferInsert> = {};
  if (body.name !== undefined) set.name = body.name?.trim() || null;
  const newEmail = body.email !== undefined ? normalizeEmail(body.email) : undefined;
  const emailChanged = newEmail !== undefined && newEmail !== normalizeEmail(user.email);
  if (emailChanged) {
    set.email = newEmail;
    set.emailVerifiedAt = null;
  }
  if (body.whatsappOptIn !== undefined) set.whatsappOptIn = body.whatsappOptIn;
  if (body.emailOptIn !== undefined) set.emailOptIn = body.emailOptIn;

  const email = set.email !== undefined ? set.email : user.email;
  const emailOptIn = set.emailOptIn ?? user.emailOptIn;
  if (emailOptIn && !email) {
    // Clearing the email turns email alerts off; asking for them without one is an error.
    if (body.emailOptIn) throw new AppError("BAD_REQUEST", "Add an email address to get email alerts");
    set.emailOptIn = false;
  }

  // Unconfirmed addresses aren't unique, so this can't collide with (or reveal) another account.
  if (Object.keys(set).length) await db.update(users).set(set).where(eq(users.id, user.id));
  const updated = await reloadUser(db, user.id);

  if (emailChanged && updated.email) {
    try {
      const sent = await sendEmailVerification(updated);
      return { user: updated, ...(sent.devVerifyUrl ? { devVerifyUrl: sent.devVerifyUrl } : {}) };
    } catch (err) {
      // The address is saved either way; "Resend link" in settings retries (and explains a 429).
      log.warn("confirmation email not sent", { userId: user.id, code: isAppError(err) ? err.code : undefined, err: isAppError(err) ? undefined : err });
    }
  }
  return { user: updated };
}

/**
 * DELETE /api/me: the user and everything that cascades from it (sessions, watches, notifications,
 * push subscriptions, Telegram link tokens; clicks stay as anonymous rows). Products the user was
 * watching get their watcher counts recomputed in the same transaction.
 */
export async function deleteAccount(db: Database, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const watched = async () =>
      (
        await tx
          .selectDistinct({ id: watches.productId })
          .from(watches)
          .where(and(eq(watches.userId, userId), eq(watches.status, "active")))
      ).map((r) => r.id);
    // Lock order: products rows first (ascending, so concurrent deletions can't deadlock), then
    // the watches the cascade removes. Re-read after locking in case a watch was added meanwhile.
    const locked = new Set<number>();
    for (let ids = await watched(); ids.some((id) => !locked.has(id)); ids = await watched()) {
      const fresh = ids.filter((id) => !locked.has(id));
      await tx.select({ id: products.id }).from(products).where(inArray(products.id, fresh)).orderBy(asc(products.id)).for("update");
      for (const id of fresh) locked.add(id);
    }
    await tx.delete(users).where(eq(users.id, userId));
    for (const productId of [...locked].sort((a, b) => a - b)) await refreshWatcherCount(tx, productId);
  });
  log.info("account deleted", { userId });
}

// ---------------------------------------------------------------- email confirmation

export const EMAIL_VERIFY_PURPOSE = "email-verify";
export const EMAIL_VERIFY_TTL_SEC = 24 * 3600;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface EmailVerifyPayload {
  u: string;
  e: string;
}

/** Absolute confirmation link for (user, address); expires in 24h. */
export function emailConfirmUrl(userId: string, email: string): string {
  const token = signToken(EMAIL_VERIFY_PURPOSE, { u: userId, e: email } satisfies EmailVerifyPayload, EMAIL_VERIFY_TTL_SEC, getEnv().SESSION_SECRET);
  return `${appUrl()}/api/me/email/confirm?token=${encodeURIComponent(token)}`;
}

/**
 * POST /api/me/email/verify (and PATCH /api/me on a new address): queue a confirmation email for
 * the user's current address. 3 per hour per user. The worker delivers it.
 */
export async function sendEmailVerification(user: Pick<UserDTO, "id" | "email" | "emailVerified">): Promise<EmailVerifyResponse> {
  if (!user.email) throw new AppError("BAD_REQUEST", "Add an email address first");
  if (user.emailVerified) return { ok: true };
  await rateLimit(LIMITS.emailVerifyUser, user.id, {
    message: "We've sent a few links already. Check your inbox (and spam), or try again in a bit",
  });
  const url = emailConfirmUrl(user.id, user.email);
  const data: EmailVerifyJobData = { email: user.email, url };
  await getQueue(QUEUES.emailVerify).add("email-verify", data, { ...JOB_OPTIONS.emailVerify });
  return exposeDevEmailLink() ? { ok: true, devVerifyUrl: url } : { ok: true };
}

export type ConfirmEmailOutcome = "verified" | "invalid";

/**
 * GET /api/me/email/confirm. A valid link for the user's *current* address confirms it. Whoever
 * proves they read the mailbox owns the address: it is removed from every other account (which
 * also keeps the verified-only unique index happy).
 */
export async function confirmEmail(db: Database, token: string | null): Promise<ConfirmEmailOutcome> {
  const data = token ? verifyToken<Partial<EmailVerifyPayload>>(EMAIL_VERIFY_PURPOSE, token, getEnv().SESSION_SECRET) : null;
  if (!data || typeof data.u !== "string" || typeof data.e !== "string" || !UUID_RE.test(data.u)) return "invalid";
  const userId = data.u;
  const email = data.e.toLowerCase();
  try {
    return await db.transaction(async (tx): Promise<ConfirmEmailOutcome> => {
      // One confirmation per address at a time, so two accounts can't both end up owning it.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`email:${email}`}))`);
      const [row] = await tx
        .select({ email: users.email, verifiedAt: users.emailVerifiedAt })
        .from(users)
        .where(eq(users.id, userId))
        .for("update");
      if (!row || normalizeEmail(row.email) !== email) return "invalid";
      await tx
        .update(users)
        .set({ email: null, emailVerifiedAt: null, emailOptIn: false })
        .where(and(sql`lower(${users.email}) = ${email}`, ne(users.id, userId)));
      if (!row.verifiedAt) await tx.update(users).set({ emailVerifiedAt: sql`now()` }).where(eq(users.id, userId));
      return "verified";
    });
  } catch (err) {
    if (isUniqueViolation(err)) return "invalid";
    throw err;
  }
}

/** POST /api/telegram/link: a one-time t.me deep link the worker's bot consumes on /start. */
export async function createTelegramLink(db: Database, user: UserDTO): Promise<{ url: string }> {
  const bot = telegramBotUsername();
  if (!bot) throw new AppError("CHANNEL_NOT_CONFIGURED", "Telegram alerts aren't set up yet");
  // base64url is within Telegram's allowed start-parameter alphabet ([A-Za-z0-9_-], max 64).
  const token = randomBytes(24).toString("base64url");
  await db.transaction(async (tx) => {
    // Only the newest link works, so a leaked older one is useless.
    await tx
      .delete(telegramLinkTokens)
      .where(and(eq(telegramLinkTokens.userId, user.id), isNull(telegramLinkTokens.usedAt)));
    await tx.insert(telegramLinkTokens).values({
      token,
      userId: user.id,
      expiresAt: new Date(Date.now() + TELEGRAM_LINK_TTL_SEC * 1000),
    });
  });
  return { url: `https://t.me/${bot}?start=${token}` };
}

/** POST /api/telegram/unlink */
export async function unlinkTelegram(db: Database, user: UserDTO): Promise<UserDTO> {
  await db.update(users).set({ telegramChatId: null, telegramUsername: null }).where(eq(users.id, user.id));
  return reloadUser(db, user.id);
}

/**
 * The worker POSTs to subscription endpoints, so only real browser push services are accepted;
 * otherwise a user could point it at internal hosts (SSRF).
 */
const PUSH_SERVICE_HOSTS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
  "web.push.apple.com",
  "push.apple.com",
  "notify.windows.com",
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "") return false;
  const host = url.hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/** Nobody has more browsers than this; each one costs a request per alert. */
export const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10;

/**
 * POST /api/push/subscribe: upsert on endpoint; a browser that changed hands moves to the new user.
 * Beyond MAX_PUSH_SUBSCRIPTIONS_PER_USER the user's oldest subscriptions are dropped.
 */
export async function subscribePush(
  db: Database,
  user: UserDTO,
  body: PushSubscribeBody,
  userAgent: string | null,
): Promise<void> {
  if (!isAllowedPushEndpoint(body.endpoint)) throw new AppError("BAD_REQUEST", "Unsupported push service");
  const values = { userId: user.id, endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth, userAgent };
  await db.transaction(async (tx) => {
    // Serialise this user's subscribes so concurrent ones can't overshoot the cap.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for("update");
    await tx
      .insert(pushSubscriptions)
      .values(values)
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: { userId: user.id, p256dh: values.p256dh, auth: values.auth, userAgent, failureCount: 0 },
      });
    const keep = tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, user.id))
      // The browser subscribing right now always stays, then the newest.
      .orderBy(sql`${pushSubscriptions.endpoint} = ${body.endpoint} DESC`, desc(pushSubscriptions.createdAt), desc(pushSubscriptions.id))
      .limit(MAX_PUSH_SUBSCRIPTIONS_PER_USER);
    await tx
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, user.id), notInArray(pushSubscriptions.id, keep)));
  });
}

/** POST /api/push/unsubscribe: only ever removes the caller's own subscription. */
export async function unsubscribePush(db: Database, user: UserDTO, endpoint: string): Promise<void> {
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, user.id)));
}
