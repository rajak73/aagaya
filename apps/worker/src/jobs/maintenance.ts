import {
  and,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  notifications,
  otpCodes,
  reconcileWatcherCounts,
  sessions,
  stockEvents,
  telegramLinkTokens,
  eq,
  sql,
  users,
  type Database,
} from "@aagaya/db";
import { ALERTING_EVENT_TYPES, type Logger } from "@aagaya/shared";
import { isSendChannel, type Queues } from "../queues";

const CHUNK = 5_000;
const ago = (ms: number) => new Date(Date.now() - ms);

/**
 * How far back the sweep re-adds fanouts: well past a fanout job's whole retry span (~11 min with
 * JOB_OPTIONS.fanout), so a job that exhausted its attempts (and was removed) gets a second run.
 */
export const FANOUT_SWEEP_WINDOW_MS = 30 * 60_000;

/** Delete in chunks so a large backlog never holds long locks. Returns rows deleted. */
async function deleteInChunks(run: () => Promise<number>): Promise<number> {
  let total = 0;
  for (;;) {
    const n = await run();
    total += n;
    if (n < CHUNK) return total;
  }
}

/** Guest (demo-only, phone-less) accounts with no session activity for this long are deleted. */
export const GUEST_IDLE_MS = 7 * 24 * 3600_000;

/**
 * Hourly cleanup of short-lived auth rows and idle guest accounts.
 * OTP rows are kept for a day after expiry so the web app can still rate-limit code requests per phone.
 * Deleting a guest cascades to its demo watches; the reconcile job fixes the watcher counts.
 */
export async function runHousekeeping(db: Database, log: Logger) {
  const now = new Date();
  const otp = await deleteInChunks(async () => {
    const ids = db.select({ id: otpCodes.id }).from(otpCodes).where(lt(otpCodes.expiresAt, ago(24 * 3600_000))).limit(CHUNK);
    return (await db.delete(otpCodes).where(inArray(otpCodes.id, ids)).returning({ id: otpCodes.id })).length;
  });
  const sess = await deleteInChunks(async () => {
    const ids = db.select({ id: sessions.id }).from(sessions).where(lt(sessions.expiresAt, now)).limit(CHUNK);
    return (await db.delete(sessions).where(inArray(sessions.id, ids)).returning({ id: sessions.id })).length;
  });
  const tokens = await deleteInChunks(async () => {
    const ids = db
      .select({ token: telegramLinkTokens.token })
      .from(telegramLinkTokens)
      .where(lt(telegramLinkTokens.expiresAt, now))
      .limit(CHUNK);
    return (
      await db
        .delete(telegramLinkTokens)
        .where(inArray(telegramLinkTokens.token, ids))
        .returning({ token: telegramLinkTokens.token })
    ).length;
  });
  const guests = await deleteInChunks(async () => {
    const idleSince = ago(GUEST_IDLE_MS);
    const ids = db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          isNull(users.phone),
          lt(users.createdAt, idleSince),
          sql`NOT EXISTS (SELECT 1 FROM ${sessions} s WHERE s.user_id = ${users.id} AND s.last_seen_at > ${idleSince.toISOString()}::timestamptz)`,
        ),
      )
      .limit(CHUNK);
    return (await db.delete(users).where(inArray(users.id, ids)).returning({ id: users.id })).length;
  });
  const result = { otpCodes: otp, sessions: sess, telegramLinkTokens: tokens, guestUsers: guests };
  log.info("housekeeping done", result);
  return result;
}

/**
 * Every minute: re-enqueue work whose enqueue may have been lost (Redis blip right after a DB commit)
 * or whose job used up its attempts (e.g. the database was down throughout): failed fanout/send jobs
 * are removed, so their ids are free again. Job ids make this a no-op for anything still known to
 * BullMQ (fanout jobs are kept 24h after completion), and fanout/send are idempotent anyway, so this
 * only ever fills gaps. A send whose last attempt reached the provider has marked its row failed,
 * so only rows the worker never got to finish are retried.
 */
export async function runRecoverySweep(db: Database, queues: Queues, log: Logger) {
  const events = await db
    .select({ id: stockEvents.id })
    .from(stockEvents)
    .where(
      and(
        inArray(stockEvents.type, [...ALERTING_EVENT_TYPES]),
        gt(stockEvents.createdAt, ago(FANOUT_SWEEP_WINDOW_MS)),
        lt(stockEvents.createdAt, ago(30_000)),
      ),
    )
    .limit(CHUNK);
  await queues.addFanouts(events.map((e) => e.id));

  const pending = await db
    .select({ id: notifications.id, channel: notifications.channel })
    .from(notifications)
    .where(
      and(
        eq(notifications.status, "pending"),
        ne(notifications.channel, "inapp"),
        gt(notifications.createdAt, ago(24 * 3600_000)),
        lt(notifications.createdAt, ago(2 * 60_000)),
      ),
    )
    .limit(CHUNK);
  const sends = pending.flatMap((n) => (isSendChannel(n.channel) ? [{ id: n.id, channel: n.channel }] : []));
  await queues.addSends(sends);

  if (events.length || sends.length) log.debug("recovery sweep", { fanouts: events.length, sends: sends.length });
  return { fanouts: events.length, sends: sends.length };
}

/**
 * Every few minutes: fix listings whose watcher_count drifted from their active watches (a writer
 * that forgot refreshWatcherCount). A drifted count means a listing is polled when nobody watches
 * it, or not polled when somebody does, so every fix is logged.
 */
export async function runReconcile(db: Database, log: Logger) {
  const fixed = await reconcileWatcherCounts(db);
  if (fixed.length) log.warn(`reconciled watcher_count on ${fixed.length} listing(s)`, { productIds: fixed.slice(0, 50) });
  return { fixed };
}
