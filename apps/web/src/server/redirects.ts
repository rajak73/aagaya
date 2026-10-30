import { and, clicks, eq, isNull, notifications, products, sql, stores, type Database } from "@aagaya/db";
import { buildOutboundUrl, CLICK_SOURCES, createLogger, type ClickSource } from "@aagaya/shared";

const log = createLogger("web:redirect");

export type ProductClickSource = Exclude<ClickSource, "notification">;

export function parseClickSource(raw: string | null): ProductClickSource {
  return raw && raw !== "notification" && (CLICK_SOURCES as readonly string[]).includes(raw)
    ? (raw as ProductClickSource)
    : "product_page";
}

/**
 * The only URLs we ever redirect to are stored product URLs (optionally affiliate-wrapped by a
 * template we control). Still, refuse anything that isn't plain http(s).
 */
export function safeOutbound(productUrl: string, affiliateTemplate: string | null): string | null {
  try {
    const target = new URL(buildOutboundUrl(productUrl, affiliateTemplate));
    return target.protocol === "https:" || target.protocol === "http:" ? target.toString() : null;
  } catch {
    return null;
  }
}

// Link-preview crawlers (WhatsApp, Telegram, Slack...) fetch links when a message arrives; that isn't a click.
// (WhatsApp's crawler identifies as "WhatsApp/2.x"; its users browse with a normal browser UA.)
const BOT_UA = /bot|crawl|spider|preview|facebookexternalhit|^WhatsApp\/|embedly|headless/i;
export const isBot = (ua: string | null) => !ua || BOT_UA.test(ua);

export interface ClickContext {
  /** Logged-in user, if any. */
  userId: string | null;
  userAgent: string | null;
  /** HEAD requests and crawlers are redirected but not recorded. */
  record: boolean;
}

/** GET /r/p/:id. Returns the outbound URL, or null for unknown products. */
export async function productClick(
  db: Database,
  productId: number,
  source: ProductClickSource,
  ctx: ClickContext,
): Promise<string | null> {
  const [row] = await db
    .select({ url: products.url, template: stores.affiliateTemplate })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(eq(products.id, productId));
  if (!row) return null;
  const target = safeOutbound(row.url, row.template);
  if (target && ctx.record) {
    await db
      .insert(clicks)
      .values({ productId, userId: ctx.userId, source, userAgent: ctx.userAgent })
      .catch((err) => log.warn("click not recorded", { productId, err }));
  }
  return target;
}

/**
 * GET /r/n/:id. Logs the click and marks the recipient's in-app notification(s) for the same
 * stock event read: tapping the WhatsApp alert should clear the badge in the app too.
 */
export async function notificationClick(db: Database, notificationId: number, ctx: ClickContext): Promise<string | null> {
  const [row] = await db
    .select({
      userId: notifications.userId,
      eventId: notifications.eventId,
      channel: notifications.channel,
      productId: products.id,
      url: products.url,
      template: stores.affiliateTemplate,
    })
    .from(notifications)
    .innerJoin(products, eq(products.id, notifications.productId))
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(eq(notifications.id, notificationId));
  if (!row) return null;
  const target = safeOutbound(row.url, row.template);
  if (!target || !ctx.record) return target;

  try {
    await db.transaction(async (tx) => {
      await tx.insert(clicks).values({
        productId: row.productId,
        notificationId,
        // The link was sent to one person; attribute it to them even when tapped logged-out (e.g. in WhatsApp).
        userId: ctx.userId ?? row.userId,
        source: "notification",
        userAgent: ctx.userAgent,
      });
      await tx
        .update(notifications)
        .set({ readAt: sql`now()` })
        .where(
          and(
            eq(notifications.userId, row.userId),
            eq(notifications.channel, "inapp"),
            isNull(notifications.readAt),
            row.eventId !== null ? eq(notifications.eventId, row.eventId) : eq(notifications.id, notificationId),
          ),
        );
    });
  } catch (err) {
    // Never block the shopper on bookkeeping.
    log.warn("notification click not recorded", { notificationId, err });
  }
  return target;
}
