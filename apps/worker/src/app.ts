import { DelayedError, Worker, type Job } from "bullmq";
import type { Redis } from "ioredis";
import type { Database } from "@aagaya/db";
import {
  QUEUE_PREFIX,
  QUEUES,
  STORE_ADAPTERS,
  STORE_RATE_LIMITS,
  type CheckJobData,
  type EmailVerifyJobData,
  type FanoutJobData,
  type Logger,
  type OtpJobData,
  type SendJobData,
} from "@aagaya/shared";
import { channelPolicy } from "./channels";
import type { WorkerConfig } from "./config";
import { runCheck, type FetchProductFn } from "./jobs/check";
import { runEmailVerify } from "./jobs/email-verify";
import { runFanout } from "./jobs/fanout";
import { runHousekeeping, runReconcile, runRecoverySweep } from "./jobs/maintenance";
import { runOtp } from "./jobs/otp";
import { runSend } from "./jobs/send";
import { buildProviders, type ChannelProvider } from "./providers";
import { ResendClient } from "./providers/email";
import { WhatsAppClient } from "./providers/whatsapp";
import { MAINTENANCE_QUEUE, Queues, SEND_CHANNELS, type SendChannel } from "./queues";
import { Scheduler } from "./scheduler";
import { Stats, startSummary } from "./stats";
import { TelegramApi } from "./telegram/api";
import { TelegramBot } from "./telegram/bot";

interface Limit {
  max: number;
  durationMs: number;
  concurrency: number;
}

/** Provider throughput limits (BullMQ limiters are global across worker processes). */
const SEND_LIMITS: Record<SendChannel, Limit> = {
  whatsapp: { max: 40, durationMs: 1_000, concurrency: 10 }, // Cloud API: 80 msg/s per number by default
  telegram: { max: 25, durationMs: 1_000, concurrency: 5 }, // Bot API: ~30 msg/s across chats
  email: { max: 2, durationMs: 1_000, concurrency: 2 }, // Resend default: 2 requests/s per team
  webpush: { max: 100, durationMs: 1_000, concurrency: 20 },
};
/** The dev outbox only writes a row and a log line. */
const DEV_LIMIT: Limit = { max: 200, durationMs: 1_000, concurrency: 20 };

export interface StartWorkerOptions {
  db: Database;
  /** Producers (queues), locks, bot state. */
  redis: Redis;
  /** BullMQ consumers; needs maxRetriesPerRequest: null. Defaults to `redis`. */
  workerRedis?: Redis;
  /** BullMQ key prefix. Defaults to QUEUE_PREFIX (shared with the web app). */
  prefix?: string;
  config: WorkerConfig;
  fetchProduct: FetchProductFn;
  log: Logger;
  /** Override providers (tests). */
  providers?: Partial<Record<SendChannel, ChannelProvider>>;
  features?: Partial<Record<"scheduler" | "telegramBot" | "maintenance" | "summary", boolean>>;
  schedulerIntervalMs?: number;
  fanoutBatchSize?: number;
}

export interface RunningWorker {
  queues: Queues;
  scheduler: Scheduler;
  stats: Stats;
  workers: Worker[];
  close(): Promise<void>;
}

export async function startWorker(opts: StartWorkerOptions): Promise<RunningWorker> {
  const { db, config, log } = opts;
  const prefix = opts.prefix ?? QUEUE_PREFIX;
  const features = { scheduler: true, telegramBot: true, maintenance: true, summary: true, ...opts.features };
  const connection = opts.workerRedis ?? opts.redis;
  const queues = new Queues(opts.redis, prefix);
  const stats = new Stats();
  const providers = { ...buildProviders(config, db, log.child("send")), ...opts.providers };
  const channels = channelPolicy(config, opts.providers);
  const workers: Worker[] = [];

  const consume = <T>(
    name: string,
    limit: Partial<Limit>,
    fn: (job: Job<T>, worker: Worker<T>, token: string | undefined) => Promise<unknown>,
  ) => {
    const worker: Worker<T> = new Worker<T>(name, (job, token) => fn(job, worker, token), {
      connection,
      prefix,
      concurrency: limit.concurrency ?? 1,
      ...(limit.max && limit.durationMs ? { limiter: { max: limit.max, duration: limit.durationMs } } : {}),
    });
    worker.on("error", (err) => log.error(`queue ${name}: worker error`, { err }));
    worker.on("failed", (job, err) => {
      if (job) log.warn(`queue ${name}: job ${job.id} failed (attempt ${job.attemptsMade}/${job.opts.attempts ?? 1})`, { err: err.message });
    });
    workers.push(worker as Worker);
    return worker;
  };

  // Checks: one queue per store adapter, each with that store's politeness limits.
  const checkLog = log.child("check");
  const fetchContext = { demoStoreBaseUrl: config.demoStoreBaseUrl, proxyUrl: config.fetchProxyUrl };
  for (const adapter of STORE_ADAPTERS) {
    consume<CheckJobData>(QUEUES.check(adapter), STORE_RATE_LIMITS[adapter], (job) =>
      runCheck(
        { db, fetchProduct: opts.fetchProduct, fetchContext, enqueueFanouts: (ids) => queues.addFanouts(ids), log: checkLog, stats },
        job.data,
      ),
    );
  }

  const fanoutLog = log.child("fanout");
  consume<FanoutJobData>(QUEUES.fanout, { concurrency: 4 }, (job) =>
    runFanout(
      {
        db,
        appUrl: config.appUrl,
        linkSecret: config.linkSecret,
        channels,
        enqueueSends: (items) => queues.addSends(items),
        log: fanoutLog,
        stats,
        batchSize: opts.fanoutBatchSize,
      },
      job.data.eventId,
    ),
  );

  const sendLog = log.child("send");
  for (const channel of SEND_CHANNELS) {
    const live = Boolean(config[channel]) && !opts.providers?.[channel];
    consume<SendJobData>(QUEUES.send(channel), live ? SEND_LIMITS[channel] : DEV_LIMIT, async (job, worker, token) => {
      const out = await runSend(
        { db, providers, channels, log: sendLog, stats },
        { notificationId: job.data.notificationId, attempt: job.attemptsMade + 1, maxAttempts: job.opts.attempts ?? 1 },
      );
      if (out.status !== "retry") return out.status;
      if (out.retryAfterMs && out.scope === "job" && token) {
        // Only this recipient is throttled: delay just this job (without using up an attempt).
        await job.moveToDelayed(Date.now() + out.retryAfterMs, token);
        throw new DelayedError();
      }
      if (out.retryAfterMs) {
        // Provider throttling: pause this channel's queue instead of burning the job's attempts.
        await worker.rateLimit(out.retryAfterMs);
        throw Worker.RateLimitError();
      }
      throw out.error;
    });
  }

  const otpLog = log.child("otp");
  const whatsappClient = config.whatsapp ? new WhatsAppClient(config.whatsapp) : null;
  consume<OtpJobData>(QUEUES.otp, { concurrency: 5 }, (job) =>
    runOtp({ whatsapp: whatsappClient, production: config.production, adminPhones: config.adminPhones, log: otpLog }, job),
  );

  const emailVerifyLog = log.child("email-verify");
  const emailClient = config.email ? new ResendClient(config.email) : null;
  // Shares Resend's 2 requests/s with send-email; a 429 just retries.
  consume<EmailVerifyJobData>(QUEUES.emailVerify, { concurrency: 1, max: 1, durationMs: 1_000 }, (job) =>
    runEmailVerify({ email: emailClient, appUrl: config.appUrl, production: config.production, log: emailVerifyLog }, job.data),
  );

  if (features.maintenance) {
    const mLog = log.child("maintenance");
    consume<unknown>(MAINTENANCE_QUEUE, { concurrency: 1 }, (job) => {
      if (job.name === "housekeeping") return runHousekeeping(db, mLog);
      if (job.name === "reconcile") return runReconcile(db, mLog);
      return runRecoverySweep(db, queues, mLog);
    });
    // Job schedulers are stored in Redis, so N worker processes still run each job once per period.
    const keep = { removeOnComplete: 50, removeOnFail: 50 };
    await queues.maintenance.upsertJobScheduler("housekeeping", { every: 3_600_000 }, { name: "housekeeping", opts: keep });
    await queues.maintenance.upsertJobScheduler("recovery", { every: 60_000 }, { name: "recovery", opts: keep });
    await queues.maintenance.upsertJobScheduler("reconcile", { every: 5 * 60_000 }, { name: "reconcile", opts: keep });
  }

  const scheduler = new Scheduler({ db, queues, log: log.child("scheduler"), intervalMs: opts.schedulerIntervalMs });
  if (features.scheduler) scheduler.start();

  let bot: TelegramBot | undefined;
  if (features.telegramBot && config.telegram) {
    bot = new TelegramBot({
      db,
      redis: opts.redis,
      api: new TelegramApi(config.telegram.botToken),
      appUrl: config.appUrl,
      keyPrefix: prefix,
      log: log.child("telegram"),
    });
    bot.start();
  }

  const stopSummary = features.summary ? startSummary({ stats, queues, log: log.child("summary") }) : undefined;

  return {
    queues,
    scheduler,
    stats,
    workers,
    async close() {
      stopSummary?.();
      await scheduler.stop();
      await bot?.stop();
      // Waits for in-flight jobs to finish; nothing new is picked up.
      await Promise.allSettled(workers.map((w) => w.close()));
      await queues.close();
    },
  };
}
