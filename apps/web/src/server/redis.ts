import { Redis } from "ioredis";
import { createLogger, getEnv } from "@aagaya/shared";

const log = createLogger("web:redis");

// Survives Next.js dev hot reloads, which would otherwise open a new connection per reload.
const g = globalThis as unknown as { __aagayaRedis?: Redis };

/** Process-wide Redis client: rate limits, resolve locks and the BullMQ producers share it. */
export function getRedis(): Redis {
  if (!g.__aagayaRedis) {
    // Fail requests fast instead of queueing them forever while Redis is down.
    const client = new Redis(getEnv().REDIS_URL, { maxRetriesPerRequest: 2, connectTimeout: 5_000 });
    let lastLogged = 0;
    client.on("error", (err) => {
      if (Date.now() - lastLogged < 30_000) return;
      lastLogged = Date.now();
      log.warn("redis error", { err });
    });
    g.__aagayaRedis = client;
  }
  return g.__aagayaRedis;
}

export async function closeRedis(): Promise<void> {
  if (g.__aagayaRedis) {
    const client = g.__aagayaRedis;
    g.__aagayaRedis = undefined;
    await client.quit().catch(() => client.disconnect());
  }
}

/** Namespace for the web app's own keys (BullMQ uses "aagaya:<queue>:..."). */
export const redisKey = (...parts: (string | number)[]) => `aagaya:web:${parts.join(":")}`;
