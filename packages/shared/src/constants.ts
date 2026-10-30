// Enum values shared by the DB schema, the web app and the worker.
// The DB package builds its pgEnums from these arrays, so add values here first.

export const STORE_ADAPTERS = ["myntra", "ajio", "shopify", "demo"] as const;
export type StoreAdapterId = (typeof STORE_ADAPTERS)[number];

export const PRODUCT_STATUSES = ["active", "not_found", "blocked", "error"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/**
 * active    - waiting for the size to come back
 * notified  - we alerted the user; they can re-arm it from the dashboard
 * paused    - user paused it
 * cancelled - user deleted it (kept for analytics)
 */
export const WATCH_STATUSES = ["active", "notified", "paused", "cancelled"] as const;
export type WatchStatus = (typeof WATCH_STATUSES)[number];

export const STOCK_EVENT_TYPES = [
  "restock",
  "sold_out",
  "price_drop",
  "price_rise",
  "new_variant",
  "variant_removed",
] as const;
export type StockEventType = (typeof STOCK_EVENT_TYPES)[number];

/** Events that fan out to watchers. Everything else is history only. */
export const ALERTING_EVENT_TYPES: readonly StockEventType[] = ["restock", "price_drop"];

export const NOTIFICATION_CHANNELS = ["inapp", "whatsapp", "telegram", "email", "webpush"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_STATUSES = ["pending", "sent", "failed", "skipped"] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const CLICK_SOURCES = ["notification", "dashboard", "product_page", "landing"] as const;
export type ClickSource = (typeof CLICK_SOURCES)[number];

export const SESSION_COOKIE = "aagaya_session";
export const SESSION_TTL_DAYS = 30;
export const OTP_TTL_SEC = 5 * 60;
export const OTP_MAX_ATTEMPTS = 5;
export const TELEGRAM_LINK_TTL_SEC = 15 * 60;
