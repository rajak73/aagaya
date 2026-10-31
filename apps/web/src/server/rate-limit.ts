import { createLogger } from "@aagaya/shared";
import { AppError } from "./errors";
import { getRedis, redisKey } from "./redis";

const log = createLogger("web:rate-limit");

// INCR + PEXPIRE in one round trip, atomically, so a key can never be left without a TTL.
const INCR_SCRIPT = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return c`;

export interface Limit {
  /** Bucket name, e.g. "otp-ip". */
  name: string;
  max: number;
  windowSec: number;
}

export const LIMITS = {
  resolveIp: { name: "resolve-ip", max: 30, windowSec: 60 },
  otpIp: { name: "otp-ip", max: 20, windowSec: 3600 },
  otpVerifyIp: { name: "otp-verify-ip", max: 30, windowSec: 900 },
  demoPatchIp: { name: "demo-patch-ip", max: 60, windowSec: 60 },
  redirectIp: { name: "redirect-ip", max: 120, windowSec: 60 },
  telegramLinkUser: { name: "tg-link-user", max: 10, windowSec: 3600 },
  /** Confirmation emails (address change + resends) per user. */
  emailVerifyUser: { name: "email-verify-user", max: 3, windowSec: 3600 },
  /** Every OTP we send costs money (WhatsApp template); a hard ceiling against SMS-pumping fraud. */
  otpGlobal: { name: "otp-global", max: 300, windowSec: 60 },
  /** Waitlist sign-up attempts (incl. re-joins) per client. */
  waitlistJoinIp: { name: "waitlist-join-ip", max: 10, windowSec: 3600 },
  /** Ceiling on sign-ups across everyone: a scripted flood of fake numbers would ruin the validation data. */
  waitlistJoinGlobal: { name: "waitlist-join-global", max: 200, windowSec: 60 },
  /** Survey / profile edits per waitlist entry. */
  waitlistUpdateEntry: { name: "waitlist-update-entry", max: 30, windowSec: 3600 },
  /** Opening a waitlist entry's private link, per client (guessing tokens is hopeless anyway). */
  waitlistClaimIp: { name: "waitlist-claim-ip", max: 30, windowSec: 3600 },
  /** Guest demo accounts per client. */
  guestIp: { name: "guest-ip", max: 5, windowSec: 3600 },
  /** Guest accounts across everyone: each one is a users row until the worker sweeps it. */
  guestGlobal: { name: "guest-global", max: 200, windowSec: 60 },
} satisfies Record<string, Limit>;

export interface LimitHit {
  /** Requests in the current window, including this one. */
  count: number;
  exceeded: boolean;
  retryAfterSec: number;
}

/** Count one request against a fixed-window limit (no throw). Redis errors propagate. */
export async function hitLimit(limit: Limit, id: string): Promise<LimitHit> {
  const windowMs = limit.windowSec * 1000;
  const now = Date.now();
  const window = Math.floor(now / windowMs);
  const count = Number(await getRedis().eval(INCR_SCRIPT, 1, redisKey("rl", limit.name, id, window), windowMs));
  return { count, exceeded: count > limit.max, retryAfterSec: ((window + 1) * windowMs - now) / 1000 };
}

/**
 * Fixed-window counter in Redis. Throws RATE_LIMITED (with Retry-After) once `max` is exceeded.
 * failOpen: on Redis errors let the request through (for paths where availability beats limits).
 */
export async function rateLimit(
  limit: Limit,
  id: string,
  opts: { failOpen?: boolean; message?: string } = {},
): Promise<void> {
  let hit: LimitHit;
  try {
    hit = await hitLimit(limit, id);
  } catch (err) {
    if (!opts.failOpen) throw err;
    log.warn("rate limit unavailable, failing open", { limit: limit.name, err });
    return;
  }
  if (hit.exceeded) throw new AppError("RATE_LIMITED", opts.message, { retryAfterSec: hit.retryAfterSec });
}

/**
 * Spend one unit of a budget everyone shares (`limit` keyed "all"). Throws RATE_LIMITED with
 * `message` once it's exhausted, and logs an error the first time per window so a flood is
 * noticed. Fails open when Redis is unavailable.
 */
export async function spendSharedBudget(
  limit: Limit,
  opts: { message: string; alert: string; context?: Record<string, unknown> },
): Promise<void> {
  let hit: LimitHit;
  try {
    hit = await hitLimit(limit, "all");
  } catch (err) {
    log.warn("shared budget unavailable, failing open", { limit: limit.name, err });
    return;
  }
  if (!hit.exceeded) return;
  if (hit.count === limit.max + 1) {
    log.error(opts.alert, { limit: limit.max, windowSec: limit.windowSec, ...opts.context });
  }
  throw new AppError("RATE_LIMITED", opts.message, { retryAfterSec: hit.retryAfterSec });
}
