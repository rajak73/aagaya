import { Queue } from "bullmq";
import {
  ALERTING_EVENT_TYPES,
  createLogger,
  JOB_OPTIONS,
  jobIds,
  NOTIFICATION_CHANNELS,
  QUEUE_PREFIX,
  QUEUES,
  STORE_ADAPTERS,
  type CheckJobData,
  type FanoutJobData,
  type OtpJobData,
  type StockEventType,
  type StoreAdapterId,
} from "@aagaya/shared";
import { getRedis } from "./redis";

const log = createLogger("web:queues");

/** Every queue the system uses, for the admin dashboard. */
export const ALL_QUEUE_NAMES: string[] = [
  ...STORE_ADAPTERS.map((a) => QUEUES.check(a)),
  QUEUES.fanout,
  ...NOTIFICATION_CHANNELS.filter((c) => c !== "inapp").map((c) => QUEUES.send(c)),
  QUEUES.otp,
  QUEUES.emailVerify,
];

const g = globalThis as unknown as { __aagayaQueues?: Map<string, Queue> };

/** Lazily created producer, shared across requests (and dev hot reloads). */
export function getQueue(name: string): Queue {
  const queues = (g.__aagayaQueues ??= new Map());
  let q = queues.get(name);
  if (!q) {
    q = new Queue(name, { connection: getRedis(), prefix: QUEUE_PREFIX });
    q.on("error", (err: Error) => log.warn("queue error", { queue: name, err }));
    queues.set(name, q);
  }
  return q;
}

export async function closeQueues(): Promise<void> {
  const queues = g.__aagayaQueues;
  g.__aagayaQueues = undefined;
  if (queues) await Promise.all([...queues.values()].map((q) => q.close()));
}

/**
 * Queue an immediate check of one listing. The job id dedupes: if a check for this listing is
 * already queued this is a no-op, except that a delayed one is promoted to run now.
 */
export async function enqueueCheck(productId: number, adapter: StoreAdapterId, reason: CheckJobData["reason"]) {
  const data: CheckJobData = { productId, reason };
  const job = await getQueue(QUEUES.check(adapter)).add("check", data, {
    ...JOB_OPTIONS.check,
    jobId: jobIds.check(productId),
  });
  if ((await job.getState()) === "delayed") await job.promote().catch(() => {});
}

/** Fan out every alerting event (restock / price drop) to its watchers. Idempotent per event id. */
export async function enqueueFanouts(events: { id: number; type: StockEventType }[]) {
  const alerting = events.filter((e) => ALERTING_EVENT_TYPES.includes(e.type));
  if (!alerting.length) return;
  await getQueue(QUEUES.fanout).addBulk(
    alerting.map((e) => ({
      name: "fanout",
      data: { eventId: e.id } satisfies FanoutJobData,
      opts: { ...JOB_OPTIONS.fanout, jobId: jobIds.fanout(e.id) },
    })),
  );
}

export async function enqueueOtp(data: OtpJobData) {
  await getQueue(QUEUES.otp).add("otp", data, { ...JOB_OPTIONS.otp });
}

export interface QueueCounts {
  name: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}

export async function getQueueCounts(): Promise<QueueCounts[]> {
  return Promise.all(
    ALL_QUEUE_NAMES.map(async (name) => {
      try {
        const c = await getQueue(name).getJobCounts("waiting", "active", "delayed", "failed");
        return { name, waiting: c.waiting ?? 0, active: c.active ?? 0, delayed: c.delayed ?? 0, failed: c.failed ?? 0 };
      } catch (err) {
        log.warn("job counts failed", { queue: name, err });
        return { name, waiting: 0, active: 0, delayed: 0, failed: 0 };
      }
    }),
  );
}
