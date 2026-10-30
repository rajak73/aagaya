import type { PublicStatsDTO } from "@/lib/contracts";

/** Below this a live count looks sad rather than social proof, so the tile shows a product fact instead. */
export const COUNTER_MIN = 100;

export const COUNTER_KEYS = ["activeWatches", "productsTracked", "restocksDetected", "alertsSent"] as const satisfies readonly (keyof PublicStatsDTO)[];

/** True when at least one landing counter is big enough to show live. */
export const hasLiveCounters = (stats: PublicStatsDTO) => COUNTER_KEYS.some((k) => stats[k] >= COUNTER_MIN);
