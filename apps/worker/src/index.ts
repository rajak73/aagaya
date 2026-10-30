import { Redis } from "ioredis";
import { createDb } from "@aagaya/db";
import { QUEUE_PREFIX, createLogger, getEnv } from "@aagaya/shared";
import { fetchProduct } from "@aagaya/stores";
import { startWorker, type RunningWorker } from "./app";
import { describeChannels, workerConfigFromEnv } from "./config";

const log = createLogger("worker");
const env = getEnv();
const config = workerConfigFromEnv(env);
const redact = (url: string) => url.replace(/\/\/[^@/]*@/, "//***@");

log.info("booting", {
  channels: describeChannels(config),
  telegramBot: config.telegram ? "on" : "off (no TELEGRAM_BOT_TOKEN)",
  appUrl: config.appUrl,
  db: redact(env.DATABASE_URL),
  redis: redact(env.REDIS_URL),
  queuePrefix: QUEUE_PREFIX,
  fetchProxy: config.fetchProxyUrl ? "on" : "off",
});

const dbHandle = createDb(env.DATABASE_URL, { max: 20 });
// Producers fail fast when Redis is down; consumers block and reconnect (BullMQ requirement).
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3 });
const workerRedis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
for (const [name, conn] of [["redis", redis], ["redis (workers)", workerRedis]] as const) {
  conn.on("error", (err) => log.warn(`${name}: ${err.message}`));
}

let app: RunningWorker | undefined;
let shuttingDown = false;

async function shutdown(reason: string, exitCode = 0): Promise<void> {
  if (shuttingDown) {
    log.warn("second signal: exiting immediately");
    process.exit(1);
  }
  shuttingDown = true;
  log.info(`${reason}: shutting down (finishing in-flight jobs)…`);
  const force = setTimeout(() => {
    log.error("shutdown took longer than 30s; forcing exit");
    process.exit(1);
  }, 30_000);
  force.unref();
  try {
    await app?.close();
    await dbHandle.close();
    await Promise.allSettled([redis.quit(), workerRedis.quit()]);
    log.info("shutdown complete");
  } catch (err) {
    log.error("error during shutdown", { err });
    exitCode = 1;
  }
  process.exit(exitCode);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (err) => log.error("unhandled rejection", { err }));
process.on("uncaughtException", (err) => {
  log.error("uncaught exception", { err, stack: err.stack });
  void shutdown("uncaught exception", 1);
});

try {
  await dbHandle.client`select 1`;
  await redis.ping();
  app = await startWorker({ db: dbHandle.db, redis, workerRedis, config, fetchProduct, log });
  log.info("worker ready", { queues: app.queues.all().map((q) => q.name) });
} catch (err) {
  log.error("failed to start", { err });
  await shutdown("startup failure", 1);
}
