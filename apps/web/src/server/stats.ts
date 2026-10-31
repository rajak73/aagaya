import { KNOWN_STORES } from "@aagaya/stores";
import { channelConfig } from "@aagaya/shared";
import { asc, eq, sql, stores, type DbOrTx } from "@aagaya/db";
import type { ChannelStatusDTO, PublicStatsDTO, StoreDTO } from "@/lib/contracts";
import { devToolsEnabled, telegramBotUsername } from "./config";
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
 * The stores we track (v1: catalog stores + the demo store), enabled only, demo last. KNOWN_STORES
 * that haven't been seeded yet are included too, so the landing page doesn't depend on when
 * `db:seed` last ran. Rows for any other store (left over from before v1 went catalog-only) are hidden.
 */
export async function listSupportedStores(db: DbOrTx): Promise<StoreDTO[]> {
  const rows = await db.select().from(stores).orderBy(asc(stores.id));
  const known = new Map(KNOWN_STORES.map((k) => [k.slug, k]));
  const isCatalogRow = (r: (typeof rows)[number]) =>
    r.adapter === "demo" ? r.slug === "demo" : known.get(r.slug)?.adapter === r.adapter;
  const catalogRows = rows.filter(isCatalogRow);
  const seeded = new Set(catalogRows.map((r) => r.slug));
  const list: StoreDTO[] = catalogRows.filter((r) => r.enabled).map(toStoreDTO);
  for (const k of KNOWN_STORES) {
    if (seeded.has(k.slug)) continue;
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
  const rank = (s: StoreDTO) => (s.adapter === "demo" ? 1 : 0);
  return list.sort((a, b) => rank(a) - rank(b) || (knownOrder.get(a.slug) ?? 0) - (knownOrder.get(b.slug) ?? 0));
}

export function getChannelStatus(): ChannelStatusDTO {
  const c = channelConfig();
  // Without WhatsApp a login code only reaches anyone through dev tools (or, for admins, the worker log).
  return { otp: c.whatsapp || devToolsEnabled(), ...c, telegramBotUsername: telegramBotUsername() };
}

/** Store row for a slug, or null. */
export async function findStoreBySlug(db: DbOrTx, slug: string) {
  const [row] = await db.select().from(stores).where(eq(stores.slug, slug));
  return row ?? null;
}
