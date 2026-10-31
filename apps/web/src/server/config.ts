import { channelConfig, getEnv, normalizeIndianPhone, type LaunchMode } from "@aagaya/shared";

// NODE_ENV, DEV_TOOLS, APP_URL, ADMIN_PHONES, CLIENT_IP_HEADER, LAUNCH_MODE and WAITLIST_GOAL are read
// live (not from the cached getEnv()) so tests can flip them.
export const isProduction = () => process.env.NODE_ENV === "production";

const trimSlash = (s: string) => s.replace(/\/+$/, "");

export const appUrl = () => trimSlash(getEnv().APP_URL);
export const demoStoreBaseUrl = () => trimSlash(getEnv().DEMO_STORE_BASE_URL);

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Dev conveniences (OTP code / email link echoed in API responses, /dev/outbox). Never in
 * production; otherwise on for a localhost APP_URL, or anywhere when forced with DEV_TOOLS=1
 * (DEV_TOOLS=0 forces them off).
 */
export function devToolsEnabled(): boolean {
  if (isProduction()) return false;
  const flag = process.env.DEV_TOOLS?.trim();
  if (flag === "1") return true;
  if (flag === "0") return false;
  try {
    return LOCAL_HOSTS.has(new URL(process.env.APP_URL?.trim() || getEnv().APP_URL).hostname);
  } catch {
    return false;
  }
}

let adminCache: { raw: string; phones: Set<string> } | undefined;

/**
 * ADMIN_PHONES normalised to E.164 so "98765 43210" in .env still matches. This is the only source
 * of admin rights (never the users.is_admin column), so removing a number revokes access at once.
 */
export function adminPhones(): Set<string> {
  const raw = process.env.ADMIN_PHONES ?? "";
  if (adminCache?.raw !== raw) {
    const phones = raw
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => normalizeIndianPhone(p) ?? p);
    adminCache = { raw, phones: new Set(phones) };
  }
  return adminCache.phones;
}

export const isAdminPhone = (phone: string | null | undefined) => !!phone && adminPhones().has(phone);

/** Telegram linking needs both the bot token (worker) and its public username (deep link). */
export function telegramBotUsername(): string | null {
  const env = getEnv();
  if (!channelConfig(env).telegram || !env.TELEGRAM_BOT_USERNAME) return null;
  return env.TELEGRAM_BOT_USERNAME.replace(/^@/, "");
}

/** OTP codes are echoed back only when nobody could otherwise receive them. */
export const exposeDevOtp = () => devToolsEnabled() && !channelConfig().whatsapp;

/** Email confirmation links are echoed back only when no email provider is configured. */
export const exposeDevEmailLink = () => devToolsEnabled() && !channelConfig().email;

/** "waitlist" until launch: real-store tracking is admin-only, the waitlist is the main CTA. */
export function launchMode(): LaunchMode {
  const raw = process.env.LAUNCH_MODE?.trim();
  return raw === "open" || raw === "waitlist" ? raw : getEnv().LAUNCH_MODE;
}

/** Size of the founding cohort ("Founding 100"). */
export function waitlistGoal(): number {
  const n = Number(process.env.WAITLIST_GOAL?.trim());
  return Number.isSafeInteger(n) && n > 0 ? n : getEnv().WAITLIST_GOAL;
}
