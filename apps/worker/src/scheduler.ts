import { sql, type Database } from "@aagaya/db";
import {
  CHECK_LEASE_SEC,
  STORE_ADAPTERS,
  STORE_RATE_LIMITS,
  type Logger,
  type StoreAdapterId,
} from "@aagaya/shared";
import type { Queues } from "./queues";

export interface ClaimedListing {
  productId: number;
  adapter: StoreAdapterId;
}

/**
 * Atomically claim up to `limit` due listings and push their next_check_at forward by the lease.
 * Due = watched (watcher_count > 0), next_check_at <= now(), store enabled. SKIP LOCKED makes
 * concurrent claimers (other worker processes) take disjoint sets, and the lease keeps a
 * claimed listing out of everyone's due set until its check reschedules it (or the lease runs
 * out because the job was lost, in which case it is simply claimed again).
 */
export async function claimDueListings(
  db: Database,
  opts: { limit: number; adapter?: StoreAdapterId; leaseSec?: number },
): Promise<ClaimedListing[]> {
  const lease = opts.leaseSec ?? CHECK_LEASE_SEC;
  const adapterFilter = opts.adapter ? sql`AND s.adapter = ${opts.adapter}` : sql``;
  const rows = await db.execute<{ id: string | number; adapter: StoreAdapterId }>(sql`
    WITH due AS (
      SELECT p.id
      FROM products p
      JOIN stores s ON s.id = p.store_id
      WHERE p.watcher_count > 0
        AND p.next_check_at <= now()
        AND s.enabled
        ${adapterFilter}
      ORDER BY p.next_check_at
      LIMIT ${opts.limit}
      FOR UPDATE OF p SKIP LOCKED
    )
    UPDATE products p
    SET next_check_at = now() + make_interval(secs => ${lease}::int)
    FROM due, stores s
    WHERE p.id = due.id AND s.id = p.store_id
    RETURNING p.id, s.adapter
  `);
  // int8 comes back from postgres.js as a string.
  return rows.map((r) => ({ productId: Number(r.id), adapter: r.adapter }));
}

/**
 * How many more checks an adapter queue can take right now: what its rate limit can process
 * within one lease (with headroom), minus what is already queued. Claiming more than that would
 * only let leases expire while jobs sit in the queue.
 */
export function adapterCapacity(adapter: StoreAdapterId, backlog: number, leaseSec = CHECK_LEASE_SEC): number {
  const { max, durationMs } = STORE_RATE_LIMITS[adapter];
  const perLease = Math.max(1, Math.floor(((max * leaseSec * 1000) / durationMs) * 0.8));
  return Math.max(0, perLease - backlog);
}

export interface SchedulerOptions {
  db: Database;
  queues: Queues;
  log: Logger;
  intervalMs?: number;
  /** Upper bound per adapter per tick. */
  maxClaimPerTick?: number;
  leaseSec?: number;
  onClaimed?: (claimed: ClaimedListing[]) => void;
}

/** Claims due listings every ~2s and enqueues one check job per listing on its adapter's queue. */
export class Scheduler {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<unknown> | undefined;
  private stopped = true;

  constructor(private readonly opts: SchedulerOptions) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.schedule(0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    await this.running;
  }

  /** One scheduling pass over every adapter. Returns the listings it enqueued. */
  async tick(): Promise<ClaimedListing[]> {
    const { db, queues, log } = this.opts;
    const out: ClaimedListing[] = [];
    for (const adapter of STORE_ADAPTERS) {
      try {
        const backlog = await queues.check[adapter].count();
        const room = Math.min(adapterCapacity(adapter, backlog, this.opts.leaseSec), this.opts.maxClaimPerTick ?? 500);
        if (room <= 0) continue;
        const claimed = await claimDueListings(db, { limit: room, adapter, leaseSec: this.opts.leaseSec });
        if (!claimed.length) continue;
        // If this add fails the claimed listings are not lost: their lease expires and they are claimed again.
        await queues.addChecks(claimed, "scheduled");
        out.push(...claimed);
      } catch (err) {
        log.error("scheduling failed", { adapter, err });
      }
    }
    if (out.length) {
      log.debug("enqueued checks", { count: out.length });
      this.opts.onClaimed?.(out);
    }
    return out;
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.tick()
        .catch((err) => this.opts.log.error("scheduler tick crashed", { err }))
        .finally(() => this.schedule(this.opts.intervalMs ?? 2_000));
    }, delayMs);
  }
}
