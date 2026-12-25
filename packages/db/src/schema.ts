import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_STATUSES,
  PRODUCT_STATUSES,
  STOCK_EVENT_TYPES,
  STORE_ADAPTERS,
  WATCH_STATUSES,
} from "@aagaya/shared";

/*
 * Data model in one paragraph:
 * a `product` is one store listing (Myntra/Ajio list each colour as its own listing; a
 * Shopify listing may hold several colours as variants). `variants` are its sizes. Users
 * create `watches` on variants. The worker checks *products*, never watches: one fetch
 * updates every variant, `applySnapshot` diffs old vs new state into `stock_events`, and
 * each restock event fans out to the active watches on that variant as `notifications`.
 */

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const created = () => ts("created_at").notNull().defaultNow();
const updated = () => ts("updated_at").notNull().defaultNow();

export const storeAdapterEnum = pgEnum("store_adapter", STORE_ADAPTERS);
export const productStatusEnum = pgEnum("product_status", PRODUCT_STATUSES);
export const watchStatusEnum = pgEnum("watch_status", WATCH_STATUSES);
export const stockEventTypeEnum = pgEnum("stock_event_type", STOCK_EVENT_TYPES);
export const notificationChannelEnum = pgEnum("notification_channel", NOTIFICATION_CHANNELS);
export const notificationStatusEnum = pgEnum("notification_status", NOTIFICATION_STATUSES);

export const stores = pgTable("stores", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  adapter: storeAdapterEnum("adapter").notNull(),
  /** Hostname without "www." */
  domain: text("domain").notNull().unique(),
  logoUrl: text("logo_url"),
  accentColor: text("accent_color"),
  /** Affiliate deep-link template containing "{url}", or null to link directly. */
  affiliateTemplate: text("affiliate_template"),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: created(),
});

export const products = pgTable(
  "products",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    storeId: integer("store_id")
      .notNull()
      .references(() => stores.id),
    externalId: text("external_id").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    brand: text("brand"),
    imageUrl: text("image_url"),
    colorLabel: text("color_label"),
    currency: text("currency").notNull().default("INR"),
    pricePaise: integer("price_paise"),
    mrpPaise: integer("mrp_paise"),
    status: productStatusEnum("status").notNull().default("active"),
    /** Denormalised count of active + notified watches across all variants. 0 = not polled. Maintained by refreshWatcherCount(). */
    watcherCount: integer("watcher_count").notNull().default(0),
    nextCheckAt: ts("next_check_at").notNull().defaultNow(),
    lastCheckedAt: ts("last_checked_at"),
    lastSuccessAt: ts("last_success_at"),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    /** not_found results in a row (other failure kinds reset it); drives the give-up rule. */
    consecutiveNotFound: integer("consecutive_not_found").notNull().default(0),
    lastError: text("last_error"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex("products_store_external_uq").on(t.storeId, t.externalId),
    // The scheduler only ever scans watched listings.
    index("products_due_idx").on(t.nextCheckAt).where(sql`watcher_count > 0`),
  ],
);

export const variants = pgTable(
  "variants",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    sizeLabel: text("size_label").notNull(),
    colorLabel: text("color_label"),
    optionValues: jsonb("option_values").$type<Record<string, string>>().notNull().default({}),
    sortOrder: integer("sort_order").notNull().default(0),
    inStock: boolean("in_stock").notNull().default(false),
    stockQty: integer("stock_qty"),
    pricePaise: integer("price_paise"),
    mrpPaise: integer("mrp_paise"),
    /** False once the variant disappears from the listing. */
    isActive: boolean("is_active").notNull().default(true),
    restockCount: integer("restock_count").notNull().default(0),
    lastInStockAt: ts("last_in_stock_at"),
    lastOutOfStockAt: ts("last_out_of_stock_at"),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex("variants_product_external_uq").on(t.productId, t.externalId)],
);

/** Only state *transitions* are stored (not every poll), so this stays small and doubles as restock history. */
export const stockEvents = pgTable(
  "stock_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    variantId: bigint("variant_id", { mode: "number" }).references(() => variants.id, { onDelete: "cascade" }),
    type: stockEventTypeEnum("type").notNull(),
    oldPricePaise: integer("old_price_paise"),
    newPricePaise: integer("new_price_paise"),
    createdAt: created(),
  },
  (t) => [
    index("stock_events_product_idx").on(t.productId, t.createdAt),
    index("stock_events_variant_idx").on(t.variantId, t.createdAt),
    // The worker's recovery sweep re-checks recent alerting events every minute.
    index("stock_events_alerting_created_idx")
      .on(t.createdAt)
      .where(sql`type IN ('restock', 'price_drop')`),
  ],
);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** E.164, e.g. +919876543210 */
  phone: text("phone").unique(),
  /** May be unconfirmed (see emailVerifiedAt); only confirmed addresses are unique, so nobody can squat one. */
  email: text("email"),
  /** Set when the user clicks the emailed confirmation link; email alerts need it. Reset when the email changes. */
  emailVerifiedAt: ts("email_verified_at"),
  name: text("name"),
  whatsappOptIn: boolean("whatsapp_opt_in").notNull().default(true),
  emailOptIn: boolean("email_opt_in").notNull().default(false),
  telegramChatId: text("telegram_chat_id").unique(),
  telegramUsername: text("telegram_username"),
  isAdmin: boolean("is_admin").notNull().default(false),
  createdAt: created(),
  lastLoginAt: ts("last_login_at"),
}, (t) => [
  uniqueIndex("users_verified_email_uq").on(sql`lower(${t.email})`).where(sql`email_verified_at IS NOT NULL`),
]);

export const otpCodes = pgTable(
  "otp_codes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    phone: text("phone").notNull(),
    /** sha256(code + SESSION_SECRET), never the raw code. */
    codeHash: text("code_hash").notNull(),
    expiresAt: ts("expires_at").notNull(),
    attempts: integer("attempts").notNull().default(0),
    consumedAt: ts("consumed_at"),
    ip: text("ip"),
    createdAt: created(),
  },
  (t) => [index("otp_codes_phone_idx").on(t.phone, t.createdAt)],
);

export const sessions = pgTable(
  "sessions",
  {
    /** sha256 hex of the opaque cookie token; the raw token is never stored. */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    userAgent: text("user_agent"),
    ip: text("ip"),
    createdAt: created(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** One-time tokens for t.me/<bot>?start=<token> account linking. */
export const telegramLinkTokens = pgTable("telegram_link_tokens", {
  token: text("token").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: created(),
});

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    failureCount: integer("failure_count").notNull().default(0),
    lastSuccessAt: ts("last_success_at"),
    createdAt: created(),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

export const watches = pgTable(
  "watches",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    variantId: bigint("variant_id", { mode: "number" })
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    status: watchStatusEnum("status").notNull().default("active"),
    /** Optional: only alert when the size is in stock at or below this price. */
    maxPricePaise: integer("max_price_paise"),
    notifyCount: integer("notify_count").notNull().default(0),
    notifiedAt: ts("notified_at"),
    source: text("source").notNull().default("web"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex("watches_user_variant_uq").on(t.userId, t.variantId),
    // Fan-out walks active watches of one variant in id order.
    index("watches_variant_active_idx").on(t.variantId, t.id).where(sql`status = 'active'`),
    index("watches_product_status_idx").on(t.productId, t.status),
    index("watches_user_idx").on(t.userId, t.createdAt),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    watchId: bigint("watch_id", { mode: "number" }).references(() => watches.id, { onDelete: "set null" }),
    eventId: bigint("event_id", { mode: "number" }).references(() => stockEvents.id, { onDelete: "set null" }),
    productId: bigint("product_id", { mode: "number" }).references(() => products.id, { onDelete: "set null" }),
    variantId: bigint("variant_id", { mode: "number" }).references(() => variants.id, { onDelete: "set null" }),
    channel: notificationChannelEnum("channel").notNull(),
    status: notificationStatusEnum("status").notNull().default("pending"),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** Tracking redirect (/r/n/<id>) the user taps. */
    url: text("url"),
    imageUrl: text("image_url"),
    /** "whatsapp-cloud" | "telegram" | "resend" | "webpush" | "dev" (dev outbox, not delivered) | "inapp" */
    provider: text("provider"),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    readAt: ts("read_at"),
    createdAt: created(),
    sentAt: ts("sent_at"),
  },
  (t) => [
    // Idempotent fan-out: a retried fanout job can never double-notify.
    uniqueIndex("notifications_event_user_channel_uq").on(t.eventId, t.userId, t.channel),
    index("notifications_user_idx").on(t.userId, t.createdAt),
    index("notifications_created_idx").on(t.createdAt),
  ],
);

export const clicks = pgTable(
  "clicks",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    notificationId: bigint("notification_id", { mode: "number" }).references(() => notifications.id, {
      onDelete: "set null",
    }),
    source: text("source").notNull(),
    userAgent: text("user_agent"),
    createdAt: created(),
  },
  (t) => [index("clicks_product_idx").on(t.productId, t.createdAt), index("clicks_created_idx").on(t.createdAt)],
);

/**
 * Pre-launch waitlist. No login: a signed cookie identifies the visitor's own entry. Position is
 * derived (join order minus WAITLIST_REFERRAL_BONUS per referral), never stored.
 */
export const waitlistEntries = pgTable(
  "waitlist_entries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** E.164 WhatsApp number. */
    phone: text("phone").notNull().unique(),
    name: text("name"),
    email: text("email"),
    referralCode: text("referral_code").notNull().unique(),
    referredById: bigint("referred_by_id", { mode: "number" }).references((): AnyPgColumn => waitlistEntries.id, {
      onDelete: "set null",
    }),
    /** Denormalised count of entries that joined with this entry's code. */
    referralCount: integer("referral_count").notNull().default(0),
    /** "referral", a utm_source, or "direct". */
    source: text("source").notNull().default("direct"),
    utm: jsonb("utm").$type<Record<string, string>>().notNull().default({}),
    /** Product link they're waiting for (strongest intent signal) and its host. */
    wantedUrl: text("wanted_url"),
    wantedDomain: text("wanted_domain"),
    /** WaitlistStoreId values. */
    stores: jsonb("stores").$type<string[]>().notNull().default([]),
    soldOutFrequency: text("sold_out_frequency"),
    wouldPay: text("would_pay"),
    /** Set when the founder lets them in (early access). */
    invitedAt: ts("invited_at"),
    userAgent: text("user_agent"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    index("waitlist_created_idx").on(t.createdAt),
    index("waitlist_referred_by_idx").on(t.referredById),
  ],
);

/** Backing data for the built-in demo store (/demo-store), used for demos and end-to-end tests. */
export interface DemoSize {
  label: string;
  inStock: boolean;
  qty: number;
}

export const demoProducts = pgTable("demo_products", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  brand: text("brand").notNull(),
  imageUrl: text("image_url").notNull(),
  colorLabel: text("color_label"),
  pricePaise: integer("price_paise").notNull(),
  mrpPaise: integer("mrp_paise").notNull(),
  sizes: jsonb("sizes").$type<DemoSize[]>().notNull(),
  createdAt: created(),
  updatedAt: updated(),
});

// ---- relations (for db.query.* with `with:`) ----

export const storesRelations = relations(stores, ({ many }) => ({ products: many(products) }));

export const productsRelations = relations(products, ({ one, many }) => ({
  store: one(stores, { fields: [products.storeId], references: [stores.id] }),
  variants: many(variants),
  watches: many(watches),
  events: many(stockEvents),
}));

export const variantsRelations = relations(variants, ({ one, many }) => ({
  product: one(products, { fields: [variants.productId], references: [products.id] }),
  watches: many(watches),
}));

export const stockEventsRelations = relations(stockEvents, ({ one }) => ({
  product: one(products, { fields: [stockEvents.productId], references: [products.id] }),
  variant: one(variants, { fields: [stockEvents.variantId], references: [variants.id] }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  watches: many(watches),
  sessions: many(sessions),
  pushSubscriptions: many(pushSubscriptions),
  notifications: many(notifications),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const pushSubscriptionsRelations = relations(pushSubscriptions, ({ one }) => ({
  user: one(users, { fields: [pushSubscriptions.userId], references: [users.id] }),
}));

export const watchesRelations = relations(watches, ({ one }) => ({
  user: one(users, { fields: [watches.userId], references: [users.id] }),
  product: one(products, { fields: [watches.productId], references: [products.id] }),
  variant: one(variants, { fields: [watches.variantId], references: [variants.id] }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
  watch: one(watches, { fields: [notifications.watchId], references: [watches.id] }),
  event: one(stockEvents, { fields: [notifications.eventId], references: [stockEvents.id] }),
  product: one(products, { fields: [notifications.productId], references: [products.id] }),
  variant: one(variants, { fields: [notifications.variantId], references: [variants.id] }),
}));

export const clicksRelations = relations(clicks, ({ one }) => ({
  product: one(products, { fields: [clicks.productId], references: [products.id] }),
  notification: one(notifications, { fields: [clicks.notificationId], references: [notifications.id] }),
}));

export type Store = typeof stores.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Variant = typeof variants.$inferSelect;
export type StockEvent = typeof stockEvents.$inferSelect;
export type User = typeof users.$inferSelect;
export type Watch = typeof watches.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type DemoProduct = typeof demoProducts.$inferSelect;
export type WaitlistEntry = typeof waitlistEntries.$inferSelect;
