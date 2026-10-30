import { z } from "zod";

// Empty strings in .env mean "not configured".
const optional = () =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().optional());

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://localhost:6380/0"),
  APP_URL: z.string().default("http://localhost:3000"),
  SESSION_SECRET: z.string().min(32),
  DEMO_STORE_BASE_URL: z.string().default("http://localhost:3000"),
  ADMIN_PHONES: z
    .string()
    .default("")
    .transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean)),
  /** Optional HTTP(S) proxy for store fetches (rotating residential proxy in production). */
  FETCH_PROXY_URL: optional(),
  /**
   * Request header holding the real client IP, set by your edge (e.g. "cf-connecting-ip" behind
   * Cloudflare). Unset: the right-most X-Forwarded-For entry (one trusted reverse proxy).
   */
  CLIENT_IP_HEADER: optional(),
  /**
   * Dev conveniences (OTP code echoed in the API, /dev/outbox). Never on in production; otherwise on
   * only for a localhost APP_URL unless forced with DEV_TOOLS=1.
   */
  DEV_TOOLS: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["0", "1"]).optional()),
  /** "waitlist" until launch: only admins can track real stores; everyone can join the waitlist and try the demo. */
  LAUNCH_MODE: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["waitlist", "open"]).default("waitlist")),
  /** Size of the founding cohort shown on the waitlist ("Founding 100"). */
  WAITLIST_GOAL: z.coerce.number().int().positive().default(100),

  WHATSAPP_TOKEN: optional(),
  WHATSAPP_PHONE_NUMBER_ID: optional(),
  WHATSAPP_RESTOCK_TEMPLATE: z.string().default("restock_alert"),
  WHATSAPP_OTP_TEMPLATE: z.string().default("login_otp"),
  WHATSAPP_TEMPLATE_LANG: z.string().default("en"),

  TELEGRAM_BOT_TOKEN: optional(),
  TELEGRAM_BOT_USERNAME: optional(),

  RESEND_API_KEY: optional(),
  EMAIL_FROM: optional(),

  VAPID_PUBLIC_KEY: optional(),
  VAPID_PRIVATE_KEY: optional(),
  VAPID_SUBJECT: z.string().default("mailto:hello@aagaya.in"),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

/** Parsed, validated environment. Throws with a readable message on misconfiguration. */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Channel availability. Unconfigured channels fall back to the dev outbox (logged + stored, not delivered). */
export function channelConfig(env: Env = getEnv()) {
  return {
    whatsapp: Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID),
    telegram: Boolean(env.TELEGRAM_BOT_TOKEN),
    email: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM),
    webpush: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY),
  };
}
