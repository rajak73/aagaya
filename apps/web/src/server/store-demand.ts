import { createLogger } from "@aagaya/shared";
import type { AdminStatsDTO } from "@/lib/contracts";
import { getRedis, redisKey } from "./redis";

const log = createLogger("web:store-demand");

/** Domains kept; when full, the least-requested (then least recently requested) one is dropped. */
export const DEMAND_MAX_DOMAINS = 200;
/** One visitor pasting the same store's links over and over counts once per this window. */
const DEDUPE_SEC = 3600;
const ADMIN_LIMIT = 50;

const countsKey = () => redisKey("store-demand", "count");
const lastKey = () => redisKey("store-demand", "last");

// KEYS: counts zset, last-seen zset. ARGV: domain, now ms, max domains, increment (0|1).
const RECORD_SCRIPT = `
local inc = tonumber(ARGV[4])
if inc == 0 and not redis.call('ZSCORE', KEYS[1], ARGV[1]) then inc = 1 end
if inc > 0 then redis.call('ZINCRBY', KEYS[1], inc, ARGV[1]) end
redis.call('ZADD', KEYS[2], ARGV[2], ARGV[1])
local max = tonumber(ARGV[3])
while redis.call('ZCARD', KEYS[1]) > max do
  local low = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  local ties = redis.call('ZRANGEBYSCORE', KEYS[1], low[2], low[2], 'LIMIT', 0, 100)
  local victim, victimAt = nil, nil
  for _, d in ipairs(ties) do
    if d ~= ARGV[1] then
      local at = tonumber(redis.call('ZSCORE', KEYS[2], d) or '0')
      if victim == nil or at < victimAt then victim, victimAt = d, at end
    end
  end
  if victim == nil then
    local two = redis.call('ZRANGE', KEYS[1], 0, 1)
    victim = two[1] == ARGV[1] and two[2] or two[1]
  end
  redis.call('ZREM', KEYS[1], victim)
  redis.call('ZREM', KEYS[2], victim)
end
return 1`;

/**
 * Record that someone pasted a link from `domain`, a store we don't support yet. Never throws:
 * demand tracking must not turn a friendly "not supported yet" into an error.
 * `visitor` (e.g. the client's rate-limit key) dedupes repeat pastes within an hour.
 */
export async function recordStoreDemand(domain: string, visitor?: string): Promise<void> {
  try {
    const redis = getRedis();
    let inc = 1;
    if (visitor) {
      const fresh = await redis.set(redisKey("store-demand", "seen", domain, visitor), "1", "EX", DEDUPE_SEC, "NX");
      inc = fresh ? 1 : 0;
    }
    await redis.eval(RECORD_SCRIPT, 2, countsKey(), lastKey(), domain, Date.now(), DEMAND_MAX_DOMAINS, inc);
  } catch (err) {
    log.warn("could not record store demand", { domain, err });
  }
}

/** Most-requested unsupported stores first (admin dashboard). Empty if Redis is unavailable. */
export async function listStoreDemand(limit = ADMIN_LIMIT): Promise<AdminStatsDTO["requestedStores"]> {
  try {
    const redis = getRedis();
    const flat = await redis.zrevrange(countsKey(), 0, limit - 1, "WITHSCORES");
    const rows: { domain: string; requests: number }[] = [];
    for (let i = 0; i < flat.length; i += 2) rows.push({ domain: flat[i]!, requests: Number(flat[i + 1]) });
    if (!rows.length) return [];
    const last = await redis.zmscore(lastKey(), ...rows.map((r) => r.domain));
    return rows.map((r, i) => ({
      ...r,
      lastRequestedAt: new Date(Number(last[i] ?? 0) || Date.now()).toISOString(),
    }));
  } catch (err) {
    log.warn("could not read store demand", { err });
    return [];
  }
}
