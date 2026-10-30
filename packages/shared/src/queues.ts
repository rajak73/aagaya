import type { NotificationChannel, StoreAdapterId } from "./constants";

/**
 * BullMQ contract between the web app (producer for some queues) and the worker.
 * Job ids double as dedupe keys: adding a job whose id already exists is a no-op,
 * so a listing can never have two checks queued at once.
 * BullMQ forbids ':' in custom job ids, hence the dashes.
 */
export const QUEUE_PREFIX = "aagaya";

export const QUEUES = {
  check: (adapter: StoreAdapterId) => `check-${adapter}` as const,
  fanout: "fanout",
  send: (channel: Exclude<NotificationChannel, "inapp">) => `send-${channel}` as const,
  otp: "otp",
} as const;

export const jobIds = {
  check: (productId: number) => `check-${productId}`,
  fanout: (eventId: number) => `fanout-${eventId}`,
  send: (notificationId: number) => `send-${notificationId}`,
} as const;

export interface CheckJobData {
  productId: number;
  reason: "scheduled" | "manual" | "demo_toggle";
}

/** One stock_events row (type restock or price_drop) to fan out to its watchers. */
export interface FanoutJobData {
  eventId: number;
}

export interface SendJobData {
  notificationId: number;
}

/** Login OTP to deliver on WhatsApp (or log, in dev). The code is short-lived. */
export interface OtpJobData {
  phone: string;
  code: string;
}

/**
 * Job options every producer must use (plain objects so this package needn't depend on bullmq).
 * check: no BullMQ retries — failures are rescheduled via recordCheckFailure's backoff — and removed
 *        on completion so the same jobId can be queued again next cycle.
 * fanout: completed jobs are kept for a day so a duplicate add of the same event is a no-op.
 */
export const JOB_OPTIONS = {
  check: { attempts: 1, removeOnComplete: true, removeOnFail: true },
  fanout: {
    attempts: 5,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 24 * 3600 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
  send: {
    attempts: 5,
    backoff: { type: "exponential", delay: 5_000 },
    removeOnComplete: { age: 3600, count: 10_000 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
  otp: {
    attempts: 3,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: true,
    removeOnFail: { age: 3600 },
  },
} as const;
