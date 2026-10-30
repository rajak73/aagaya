import { afterAll } from "vitest";
import { closeDb } from "@aagaya/db";
import { closeQueues } from "@/server/queues";
import { closeRedis } from "@/server/redis";

// Refuse to run (and truncate) against anything that isn't clearly a test database.
const dbUrl = process.env.DATABASE_URL ?? "";
const redisUrl = process.env.REDIS_URL ?? "";
if (!/\/[\w-]*_test[\w-]*$/.test(dbUrl)) throw new Error(`refusing to run tests against ${dbUrl}`);
if (!/\/([1-9]\d*)$/.test(redisUrl)) throw new Error(`tests need a non-zero Redis db, got ${redisUrl}`);

afterAll(async () => {
  await closeQueues();
  await closeRedis();
  await closeDb();
});
