import type { Logger } from "@aagaya/shared";
import type { Queues } from "./queues";

const COUNTERS = ["checksOk", "checksFailed", "alerts", "notifications", "sent", "sendFailed"] as const;
export type Counter = (typeof COUNTERS)[number];

/** Per-process counters for the once-a-minute summary line. */
export class Stats {
  private counts = Stats.zero();

  private static zero(): Record<Counter, number> {
    return Object.fromEntries(COUNTERS.map((c) => [c, 0])) as Record<Counter, number>;
  }

  inc(counter: Counter, by = 1): void {
    this.counts[counter] += by;
  }

  /** Current counts, reset to zero. */
  drain(): Record<Counter, number> {
    const out = this.counts;
    this.counts = Stats.zero();
    return out;
  }
}

/** Logs a one-line summary every intervalMs. Returns a stop function. */
export function startSummary(deps: { stats: Stats; queues: Queues; log: Logger; intervalMs?: number }): () => void {
  const { stats, queues, log } = deps;
  const timer = setInterval(() => {
    void (async () => {
      const c = stats.drain();
      const depths: Record<string, string> = {};
      try {
        for (const q of queues.all()) {
          const n = await q.getJobCounts("waiting", "active", "delayed", "failed");
          if (n.waiting || n.active || n.delayed || n.failed) {
            depths[q.name] = `${n.waiting}w/${n.active}a/${n.delayed}d/${n.failed}f`;
          }
        }
      } catch (err) {
        depths.error = (err as Error).message;
      }
      log.info(
        `last 1m: checks ${c.checksOk} ok / ${c.checksFailed} failed · ${c.alerts} alerts · ` +
          `${c.notifications} notifications · sends ${c.sent} ok / ${c.sendFailed} failed`,
        { queues: Object.keys(depths).length ? depths : "all empty" },
      );
    })();
  }, deps.intervalMs ?? 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
