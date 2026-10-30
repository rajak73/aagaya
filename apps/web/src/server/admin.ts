import { eq, products, sql, stores, type DbOrTx } from "@aagaya/db";
import { NOTIFICATION_CHANNELS, type NotificationChannel } from "@aagaya/shared";
import type { AdminStatsDTO } from "@/lib/contracts";
import { iso } from "./dto";
import { AppError } from "./errors";
import { enqueueCheck, getQueueCounts } from "./queues";
import { listStoreDemand } from "./store-demand";

const TOP_LIMIT = 10;

const num = (v: unknown) => Number(v ?? 0);
const date = (v: unknown) => (v === null || v === undefined ? null : v instanceof Date ? v : new Date(String(v)));

/** GET /api/admin/stats: a handful of aggregate queries (run in parallel) plus BullMQ counts. */
export async function getAdminStats(db: DbOrTx): Promise<AdminStatsDTO> {
  const [totalsRows, byStore, byChannelRows, topProducts, failures, queues, requestedStores] = await Promise.all([
    db.execute<Record<string, unknown>>(sql`
      SELECT
        (SELECT count(*) FROM users) AS users,
        (SELECT count(*) FROM products WHERE watcher_count > 0) AS products_tracked,
        (SELECT count(*) FROM watches WHERE status = 'active') AS active_watches,
        (SELECT count(*) FROM stock_events WHERE type = 'restock' AND created_at > now() - interval '24 hours') AS restocks_24h,
        (SELECT count(*) FROM notifications WHERE status = 'sent' AND sent_at > now() - interval '24 hours') AS sent_24h,
        (SELECT count(*) FROM clicks WHERE created_at > now() - interval '24 hours') AS clicks_24h,
        (SELECT count(*) FROM products WHERE watcher_count > 0 AND next_check_at <= now()) AS due_now,
        (SELECT count(*) FROM products WHERE watcher_count > 0 AND consecutive_failures > 0) AS failing,
        (SELECT count(*) FROM products WHERE watcher_count > 0 AND status = 'blocked') AS blocked,
        (SELECT count(*) FROM products WHERE watcher_count > 0 AND status = 'not_found') AS not_found
    `),
    db.execute<Record<string, unknown>>(sql`
      SELECT s.slug, s.name,
             count(p.id) AS products,
             coalesce(sum(p.watcher_count), 0) AS watchers,
             count(p.id) FILTER (WHERE p.watcher_count > 0 AND p.consecutive_failures > 0) AS failing
      FROM stores s
      LEFT JOIN products p ON p.store_id = s.id
      GROUP BY s.id
      ORDER BY watchers DESC, s.id
    `),
    db.execute<Record<string, unknown>>(sql`
      SELECT channel, status, count(*) AS n
      FROM notifications
      WHERE created_at > now() - interval '24 hours'
      GROUP BY channel, status
    `),
    db.execute<Record<string, unknown>>(sql`
      SELECT p.id, p.title, p.image_url, s.name AS store_name, p.watcher_count,
             (SELECT coalesce(sum(v.restock_count), 0) FROM variants v WHERE v.product_id = p.id) AS restock_count
      FROM products p
      JOIN stores s ON s.id = p.store_id
      WHERE p.watcher_count > 0
      ORDER BY p.watcher_count DESC, p.id
      LIMIT ${TOP_LIMIT}
    `),
    db.execute<Record<string, unknown>>(sql`
      SELECT p.id, p.title, s.name AS store_name, p.last_error, p.consecutive_failures, p.last_checked_at
      FROM products p
      JOIN stores s ON s.id = p.store_id
      WHERE p.consecutive_failures > 0
      ORDER BY p.last_checked_at DESC NULLS LAST, p.id
      LIMIT ${TOP_LIMIT}
    `),
    getQueueCounts(),
    listStoreDemand(),
  ]);

  const t = totalsRows[0] ?? {};
  const channelCounts = new Map<NotificationChannel, { sent: number; failed: number; pending: number }>(
    NOTIFICATION_CHANNELS.map((c) => [c, { sent: 0, failed: 0, pending: 0 }]),
  );
  for (const r of byChannelRows) {
    const bucket = channelCounts.get(r.channel as NotificationChannel);
    const status = r.status as string;
    if (bucket && (status === "sent" || status === "failed" || status === "pending")) bucket[status] = num(r.n);
  }

  return {
    totals: {
      users: num(t.users),
      productsTracked: num(t.products_tracked),
      activeWatches: num(t.active_watches),
      restocks24h: num(t.restocks_24h),
      notificationsSent24h: num(t.sent_24h),
      clicks24h: num(t.clicks_24h),
    },
    checks: { dueNow: num(t.due_now), failing: num(t.failing), blocked: num(t.blocked), notFound: num(t.not_found) },
    byStore: byStore.map((r) => ({
      slug: String(r.slug),
      name: String(r.name),
      products: num(r.products),
      watchers: num(r.watchers),
      failing: num(r.failing),
    })),
    byChannel: [...channelCounts].map(([channel, c]) => ({ channel, ...c })),
    topProducts: topProducts.map((r) => ({
      id: num(r.id),
      title: String(r.title),
      imageUrl: (r.image_url as string | null) ?? null,
      storeName: String(r.store_name),
      watcherCount: num(r.watcher_count),
      restockCount: num(r.restock_count),
    })),
    recentFailures: failures.map((r) => ({
      productId: num(r.id),
      title: String(r.title),
      storeName: String(r.store_name),
      lastError: (r.last_error as string | null) ?? null,
      consecutiveFailures: num(r.consecutive_failures),
      lastCheckedAt: iso(date(r.last_checked_at)),
    })),
    queues,
    requestedStores,
  };
}

/** POST /api/admin/products/:id/check */
export async function requestManualCheck(db: DbOrTx, productId: number): Promise<void> {
  const [row] = await db
    .select({ id: products.id, adapter: stores.adapter })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(eq(products.id, productId));
  if (!row) throw new AppError("NOT_FOUND", "Product not found");
  await enqueueCheck(row.id, row.adapter, "manual");
}
