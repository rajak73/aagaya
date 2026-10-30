import { KNOWN_STORES } from "@aagaya/stores";
import { channelConfig } from "@aagaya/shared";
import { asc, eq, sql, stores, type DbOrTx } from "@aagaya/db";
import type { ChannelStatusDTO, PublicStatsDTO, StoreDTO } from "@/lib/contracts";
import { telegramBotUsername } from "./config";
import { toStoreDTO } from "./dto";

const PUBLIC_STATS_TTL_MS = 30_000;
let statsCache: { at: number; value: PublicStatsDTO } | undefined;

/** Landing counters. Cached briefly in-process: four full counts per landing view would add up. */
export async function getPublicStats(db: DbOrTx, opts: { fresh?: boolean } = {}): Promise<PublicStatsDTO> {
  if (!opts.fresh && statsCache && Date.now() - statsCache.at < PUBLIC_STATS_TTL_MS) return statsCache.value;
  const [row] = await db.execute<{
    products_tracked: number;
    active_watches: number;
    restocks: number;
    alerts: number;
  }>(sql`
    SELECT
      (SELECT count(*) FROM products WHERE watcher_count > 0)::int AS products_tracked,
      (SELECT count(*) FROM watches WHERE status = 'active')::int AS active_watches,
      (SELECT count(*) FROM stock_events WHERE type = 'restock')::int AS restocks,
      (SELECT count(*) FROM notifications WHERE status = 'sent')::int AS alerts
  `);
  const value: PublicStatsDTO = {
    productsTracked: row?.products_tracked ?? 0,
    activeWatches: row?.active_watches ?? 0,
    restocksDetected: row?.restocks ?? 0,
    alertsSent: row?.alerts ?? 0,
  };
  statsCache = { at: Date.now(), value };
  return value;
}

/**
 * Enabled stores, demo store last. KNOWN_STORES that haven't been seeded yet are included too,
 * so the landing page doesn't depend on when `db:seed` last ran.
 */
export async function listSupportedStores(db: DbOrTx): Promise<StoreDTO[]> {
  const rows = await db.select().from(stores).orderBy(asc(stores.id));
  const bySlug = new Set(rows.map((r) => r.slug));
  const list: StoreDTO[] = rows.filter((r) => r.enabled).map(toStoreDTO);
  for (const k of KNOWN_STORES) {
    if (bySlug.has(k.slug)) continue;
    list.push({
      slug: k.slug,
      name: k.name,
      domain: k.domain,
      adapter: k.adapter,
      logoUrl: k.logoUrl ?? null,
      accentColor: k.accentColor ?? null,
    });
  }
  const knownOrder = new Map(KNOWN_STORES.map((k, i) => [k.slug, i]));
  const rank = (s: StoreDTO) => (s.adapter === "demo" ? 2 : knownOrder.has(s.slug) ? 0 : 1);
  return list
    .map((s, i) => ({ s, i }))
    .sort((a, b) => rank(a.s) - rank(b.s) || (knownOrder.get(a.s.slug) ?? a.i) - (knownOrder.get(b.s.slug) ?? b.i))
    .map(({ s }) => s);
}

export function getChannelStatus(): ChannelStatusDTO {
  const c = channelConfig();
  return { ...c, telegramBotUsername: telegramBotUsername() };
}

/** Store row for a slug, or null. */
export async function findStoreBySlug(db: DbOrTx, slug: string) {
  const [row] = await db.select().from(stores).where(eq(stores.slug, slug));
  return row ?? null;
}
