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
