import { randomBytes } from "node:crypto";
import { and, eq, isNull, pushSubscriptions, telegramLinkTokens, users, type Database } from "@aagaya/db";
import { TELEGRAM_LINK_TTL_SEC } from "@aagaya/shared";
import type { PushSubscribeBody, UpdateMeBody, UserDTO } from "@/lib/contracts";
import { loadUserDTO } from "./auth";
import { telegramBotUsername } from "./config";
import { AppError, isUniqueViolation } from "./errors";

async function reloadUser(db: Database, userId: string): Promise<UserDTO> {
  const user = await loadUserDTO(db, userId);
  if (!user) throw new AppError("UNAUTHORIZED");
  return user;
}

/** PATCH /api/me */
export async function updateMe(db: Database, user: UserDTO, body: UpdateMeBody): Promise<UserDTO> {
  const set: Partial<typeof users.$inferInsert> = {};
  if (body.name !== undefined) set.name = body.name?.trim() || null;
  if (body.email !== undefined) set.email = body.email?.trim().toLowerCase() || null;
  if (body.whatsappOptIn !== undefined) set.whatsappOptIn = body.whatsappOptIn;
  if (body.emailOptIn !== undefined) set.emailOptIn = body.emailOptIn;

  const email = set.email !== undefined ? set.email : user.email;
  const emailOptIn = set.emailOptIn ?? user.emailOptIn;
  if (emailOptIn && !email) {
    // Clearing the email turns email alerts off; asking for them without one is an error.
    if (body.emailOptIn) throw new AppError("BAD_REQUEST", "Add an email address to get email alerts");
    set.emailOptIn = false;
  }

  if (Object.keys(set).length) {
    try {
      await db.update(users).set(set).where(eq(users.id, user.id));
    } catch (err) {
      if (isUniqueViolation(err)) throw new AppError("BAD_REQUEST", "That email is already used by another account");
      throw err;
    }
  }
  return reloadUser(db, user.id);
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

/** POST /api/push/subscribe: upsert on endpoint; a browser that changed hands moves to the new user. */
export async function subscribePush(
  db: Database,
  user: UserDTO,
  body: PushSubscribeBody,
  userAgent: string | null,
): Promise<void> {
  if (!isAllowedPushEndpoint(body.endpoint)) throw new AppError("BAD_REQUEST", "Unsupported push service");
  const values = { userId: user.id, endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth, userAgent };
  await db
    .insert(pushSubscriptions)
    .values(values)
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId: user.id, p256dh: values.p256dh, auth: values.auth, userAgent, failureCount: 0 },
    });
}

/** POST /api/push/unsubscribe: only ever removes the caller's own subscription. */
export async function unsubscribePush(db: Database, user: UserDTO, endpoint: string): Promise<void> {
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, user.id)));
}
