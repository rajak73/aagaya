import { channelConfig, normalizeIndianPhone, type Env } from "@aagaya/shared";

export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  restockTemplate: string;
  otpTemplate: string;
  lang: string;
}

export interface TelegramConfig {
  botToken: string;
  botUsername: string | null;
}

export interface EmailConfig {
  apiKey: string;
  from: string;
}

export interface WebPushConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** Everything the worker needs from the environment, resolved once at boot. A null channel = dev outbox (off in production). */
export interface WorkerConfig {
  production: boolean;
  /** ADMIN_PHONES normalised to E.164. */
  adminPhones: ReadonlySet<string>;
  /** No trailing slash. */
  appUrl: string;
  /** Signs /r/n tracking links. SESSION_SECRET, shared with the web app, which verifies them. */
  linkSecret: string;
  demoStoreBaseUrl: string;
  fetchProxyUrl?: string;
  whatsapp: WhatsAppConfig | null;
  telegram: TelegramConfig | null;
  email: EmailConfig | null;
  webpush: WebPushConfig | null;
}

export function workerConfigFromEnv(env: Env): WorkerConfig {
  const live = channelConfig(env);
  return {
    production: env.NODE_ENV === "production",
    adminPhones: new Set(env.ADMIN_PHONES.map((p) => normalizeIndianPhone(p) ?? p)),
    appUrl: env.APP_URL.replace(/\/+$/, ""),
    linkSecret: env.SESSION_SECRET,
    demoStoreBaseUrl: env.DEMO_STORE_BASE_URL,
    fetchProxyUrl: env.FETCH_PROXY_URL,
    whatsapp: live.whatsapp
      ? {
          token: env.WHATSAPP_TOKEN!,
          phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID!,
          restockTemplate: env.WHATSAPP_RESTOCK_TEMPLATE,
          otpTemplate: env.WHATSAPP_OTP_TEMPLATE,
          lang: env.WHATSAPP_TEMPLATE_LANG,
        }
      : null,
    telegram: live.telegram ? { botToken: env.TELEGRAM_BOT_TOKEN!, botUsername: env.TELEGRAM_BOT_USERNAME ?? null } : null,
    email: live.email ? { apiKey: env.RESEND_API_KEY!, from: env.EMAIL_FROM! } : null,
    webpush: live.webpush
      ? { publicKey: env.VAPID_PUBLIC_KEY!, privateKey: env.VAPID_PRIVATE_KEY!, subject: env.VAPID_SUBJECT }
      : null,
  };
}

/** { whatsapp: "live" | "dev" | "off", ... } for the boot log. Production never uses the dev outbox. */
export function describeChannels(config: WorkerConfig): Record<string, "live" | "dev" | "off"> {
  const mode = (on: unknown) => (on ? "live" : config.production ? "off" : "dev");
  return {
    whatsapp: mode(config.whatsapp),
    telegram: mode(config.telegram),
    email: mode(config.email),
    webpush: mode(config.webpush),
  };
}
