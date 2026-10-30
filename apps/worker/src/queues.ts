import { Queue, type JobsOptions } from "bullmq";
import type { Redis } from "ioredis";
import {
  JOB_OPTIONS,
  QUEUES,
  STORE_ADAPTERS,
  jobIds,
  type CheckJobData,
  type EmailVerifyJobData,
  type FanoutJobData,
  type NotificationChannel,
  type OtpJobData,
  type SendJobData,
  type StoreAdapterId,
} from "@aagaya/shared";

export const SEND_CHANNELS = ["whatsapp", "telegram", "email", "webpush"] as const satisfies readonly Exclude<
  NotificationChannel,
  "inapp"
>[];
export type SendChannel = (typeof SEND_CHANNELS)[number];

export const isSendChannel = (c: NotificationChannel): c is SendChannel => c !== "inapp";

/** Worker-internal queue for repeatable housekeeping jobs; not part of the web contract. */
export const MAINTENANCE_QUEUE = "maintenance";

export interface SendItem {
  id: number;
  channel: SendChannel;
}

const mapAdapters = <T>(fn: (a: StoreAdapterId) => T) =>
  Object.fromEntries(STORE_ADAPTERS.map((a) => [a, fn(a)])) as Record<StoreAdapterId, T>;
const mapChannels = <T>(fn: (c: SendChannel) => T) =>
  Object.fromEntries(SEND_CHANNELS.map((c) => [c, fn(c)])) as Record<SendChannel, T>;

/**
 * Producer handles for every queue the worker touches. Job ids come from `jobIds`, so adding
 * the same check/fanout/send twice is a no-op while the first one still exists in Redis.
 */
export class Queues {
  readonly check: Record<StoreAdapterId, Queue<CheckJobData>>;
  readonly fanout: Queue<FanoutJobData>;
  readonly send: Record<SendChannel, Queue<SendJobData>>;
  readonly otp: Queue<OtpJobData>;
  readonly emailVerify: Queue<EmailVerifyJobData>;
  readonly maintenance: Queue;

  constructor(connection: Redis, readonly prefix: string) {
    const opts = { connection, prefix };
    this.check = mapAdapters((a) => new Queue<CheckJobData>(QUEUES.check(a), opts));
    this.fanout = new Queue<FanoutJobData>(QUEUES.fanout, opts);
    this.send = mapChannels((c) => new Queue<SendJobData>(QUEUES.send(c), opts));
    this.otp = new Queue<OtpJobData>(QUEUES.otp, opts);
    this.emailVerify = new Queue<EmailVerifyJobData>(QUEUES.emailVerify, opts);
    this.maintenance = new Queue(MAINTENANCE_QUEUE, opts);
  }

  all(): Queue[] {
    return [...Object.values(this.check), this.fanout, ...Object.values(this.send), this.otp, this.emailVerify, this.maintenance];
  }

  async addChecks(items: { productId: number; adapter: StoreAdapterId }[], reason: CheckJobData["reason"]): Promise<void> {
    const byAdapter = new Map<StoreAdapterId, number[]>();
    for (const it of items) byAdapter.set(it.adapter, [...(byAdapter.get(it.adapter) ?? []), it.productId]);
    await Promise.all(
      [...byAdapter].map(([adapter, ids]) =>
        this.check[adapter].addBulk(
          ids.map((productId) => ({
            name: "check",
            data: { productId, reason },
            opts: { ...JOB_OPTIONS.check, jobId: jobIds.check(productId) } satisfies JobsOptions,
          })),
        ),
      ),
    );
  }

  async addFanouts(eventIds: number[]): Promise<void> {
    if (!eventIds.length) return;
    await this.fanout.addBulk(
      eventIds.map((eventId) => ({
        name: "fanout",
        data: { eventId },
        opts: { ...JOB_OPTIONS.fanout, jobId: jobIds.fanout(eventId) } satisfies JobsOptions,
      })),
    );
  }

  async addSends(items: SendItem[]): Promise<void> {
    const byChannel = new Map<SendChannel, number[]>();
    for (const it of items) byChannel.set(it.channel, [...(byChannel.get(it.channel) ?? []), it.id]);
    await Promise.all(
      [...byChannel].map(([channel, ids]) =>
        this.send[channel].addBulk(
          ids.map((notificationId) => ({
            name: "send",
            data: { notificationId },
            opts: { ...JOB_OPTIONS.send, jobId: jobIds.send(notificationId) } satisfies JobsOptions,
          })),
        ),
      ),
    );
  }

  async close(): Promise<void> {
    await Promise.allSettled(this.all().map((q) => q.close()));
  }
}
