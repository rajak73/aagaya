// Enum values shared by the DB schema, the web app and the worker.
// The DB package builds its pgEnums from these arrays, so add values here first.

export const STORE_ADAPTERS = ["myntra", "ajio", "shopify", "demo"] as const;
export type StoreAdapterId = (typeof STORE_ADAPTERS)[number];

export const PRODUCT_STATUSES = ["active", "not_found", "blocked", "error"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/**
 * active    - waiting for the size to come back
 * notified  - we alerted the user; it goes back to active by itself once the size sells out again
 *             (or its price goes back above the target), so the next restock alerts again
 * paused    - user paused it
 * cancelled - user deleted it (kept for analytics)
 */
export const WATCH_STATUSES = ["active", "notified", "paused", "cancelled"] as const;
export type WatchStatus = (typeof WATCH_STATUSES)[number];

/** One watch alerts at most once per this many minutes, however often its size flaps in and out of stock. */
export const ALERT_COOLDOWN_MIN = 30;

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

// ---- launch mode & waitlist ----

/** "waitlist": pre-launch validation (demo store open to all, real stores admin-only). "open": live. */
export const LAUNCH_MODES = ["waitlist", "open"] as const;
export type LaunchMode = (typeof LAUNCH_MODES)[number];

export const WAITLIST_COOKIE = "aagaya_wl";
/** Each friend who joins with your link moves you up this many places. */
export const WAITLIST_REFERRAL_BONUS = 5;

export const SOLD_OUT_FREQUENCIES = ["rarely", "sometimes", "often", "always"] as const;
export type SoldOutFrequency = (typeof SOLD_OUT_FREQUENCIES)[number];

/** Willingness to pay for a ₹49/month "instant alerts" plan. */
export const WOULD_PAY_OPTIONS = ["yes", "maybe", "no"] as const;
export type WouldPay = (typeof WOULD_PAY_OPTIONS)[number];

/**
 * "Where do you shop?" survey options. Includes stores we don't support yet on purpose: the
 * answers tell us which store to add next.
 */
export const WAITLIST_STORE_OPTIONS = [
  { id: "myntra", label: "Myntra", supported: true },
  { id: "ajio", label: "AJIO", supported: true },
  { id: "nike", label: "Nike", supported: false },
  { id: "adidas", label: "Adidas", supported: false },
  { id: "puma", label: "Puma", supported: false },
  { id: "superkicks", label: "Superkicks", supported: true },
  { id: "crepdogcrew", label: "Crep Dog Crew", supported: true },
  { id: "vegnonveg", label: "VegNonVeg", supported: false },
  { id: "snitch", label: "Snitch", supported: true },
  { id: "souledstore", label: "The Souled Store", supported: false },
  { id: "hm", label: "H&M", supported: false },
  { id: "zara", label: "Zara", supported: false },
  { id: "uniqlo", label: "Uniqlo", supported: false },
  { id: "amazon", label: "Amazon Fashion", supported: false },
  { id: "flipkart", label: "Flipkart", supported: false },
  { id: "other", label: "Something else", supported: false },
] as const;
export type WaitlistStoreId = (typeof WAITLIST_STORE_OPTIONS)[number]["id"];
