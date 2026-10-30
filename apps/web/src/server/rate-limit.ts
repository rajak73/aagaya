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
} satisfies Record<string, Limit>;

/**
 * Fixed-window counter in Redis. Throws RATE_LIMITED (with Retry-After) once `max` is exceeded.
 * failOpen: on Redis errors let the request through (for paths where availability beats limits).
 */
export async function rateLimit(limit: Limit, id: string, opts: { failOpen?: boolean } = {}): Promise<void> {
  const windowMs = limit.windowSec * 1000;
  const now = Date.now();
  const window = Math.floor(now / windowMs);
  let count: number;
  try {
    count = Number(await getRedis().eval(INCR_SCRIPT, 1, redisKey("rl", limit.name, id, window), windowMs));
  } catch (err) {
    if (!opts.failOpen) throw err;
    log.warn("rate limit unavailable, failing open", { limit: limit.name, err });
    return;
  }
  if (count > limit.max) {
    throw new AppError("RATE_LIMITED", undefined, { retryAfterSec: ((window + 1) * windowMs - now) / 1000 });
  }
}
