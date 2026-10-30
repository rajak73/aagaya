import {
  and,
  gt,
  inArray,
  lt,
  ne,
  notifications,
  otpCodes,
  sessions,
  stockEvents,
  telegramLinkTokens,
  eq,
  type Database,
} from "@aagaya/db";
import { ALERTING_EVENT_TYPES, type Logger } from "@aagaya/shared";
import { isSendChannel, type Queues } from "../queues";

const CHUNK = 5_000;
const ago = (ms: number) => new Date(Date.now() - ms);

/** Delete in chunks so a large backlog never holds long locks. Returns rows deleted. */
async function deleteInChunks(run: () => Promise<number>): Promise<number> {
  let total = 0;
  for (;;) {
    const n = await run();
    total += n;
    if (n < CHUNK) return total;
  }
}

/**
 * Hourly cleanup of short-lived auth rows.
 * OTP rows are kept for a day after expiry so the web app can still rate-limit code requests per phone.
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
  const result = { otpCodes: otp, sessions: sess, telegramLinkTokens: tokens };
  log.info("housekeeping done", result);
  return result;
}

/**
 * Every minute: re-enqueue work whose enqueue may have been lost (Redis blip right after a DB commit).
 * Job ids make this a no-op for anything still known to BullMQ (fanout jobs are kept 24h after
 * completion), and fanout/send are idempotent anyway, so this only ever fills gaps.
 */
export async function runRecoverySweep(db: Database, queues: Queues, log: Logger) {
  const events = await db
    .select({ id: stockEvents.id })
    .from(stockEvents)
    .where(
      and(
        inArray(stockEvents.type, [...ALERTING_EVENT_TYPES]),
        gt(stockEvents.createdAt, ago(15 * 60_000)),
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
