import { channelConfig, getEnv, normalizeIndianPhone } from "@aagaya/shared";

// NODE_ENV is read live (not from the cached getEnv()) so tests can flip it.
export const isProduction = () => process.env.NODE_ENV === "production";

const trimSlash = (s: string) => s.replace(/\/+$/, "");

export const appUrl = () => trimSlash(getEnv().APP_URL);
export const demoStoreBaseUrl = () => trimSlash(getEnv().DEMO_STORE_BASE_URL);

/** ADMIN_PHONES normalised to E.164 so "98765 43210" in .env still matches. */
export function adminPhones(): Set<string> {
  return new Set(getEnv().ADMIN_PHONES.map((p) => normalizeIndianPhone(p) ?? p));
}

/** Telegram linking needs both the bot token (worker) and its public username (deep link). */
export function telegramBotUsername(): string | null {
  const env = getEnv();
  if (!channelConfig(env).telegram || !env.TELEGRAM_BOT_USERNAME) return null;
  return env.TELEGRAM_BOT_USERNAME.replace(/^@/, "");
}

/** OTP codes are echoed back only when nobody could otherwise receive them. */
export const exposeDevOtp = () => !isProduction() && !channelConfig().whatsapp;
