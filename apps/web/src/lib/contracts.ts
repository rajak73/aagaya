/**
 * Web API contract shared by the frontend (pages/components) and the backend (route handlers).
 * Do not change shapes unilaterally: both sides are built against this file.
 *
 * Conventions
 * - JSON in, JSON out. Dates are ISO-8601 strings. Money is integer paise.
 * - Success responses are the documented object. Errors are `ApiError` with a matching HTTP status.
 * - Auth is an httpOnly session cookie (SESSION_COOKIE from @aagaya/shared); endpoints marked
 *   [auth] return 401 UNAUTHORIZED without it. [admin] additionally needs user.isAdmin.
 *
 * Endpoints
 *   GET    /api/stores                      -> { stores: StoreDTO[] }                     supported stores (landing)
 *   GET    /api/stats/public                -> PublicStatsDTO                             landing counters
 *   GET    /api/channels                    -> ChannelStatusDTO                           which channels are live vs dev outbox
 *   POST   /api/products/resolve            ResolveBody -> { product: ProductDTO }        paste-a-link; deduped + cached;
 *                                                                                         only catalog stores (KNOWN_STORES + demo)
 *   GET    /api/products/:id                -> ProductPageDTO                             public product page data
 *
 *   POST   /api/auth/otp/request            OtpRequestBody -> OtpRequestResponse
 *   POST   /api/auth/otp/verify             OtpVerifyBody -> { user: UserDTO }            sets the session cookie
 *   POST   /api/auth/logout                 -> { ok: true }
 *   POST   /api/auth/guest                  -> { user: UserDTO }                          guest session, demo store only (no OTP)
 *   DELETE /api/me                  [auth]  -> { ok: true }                               deletes the account and all its data
 *   GET    /api/me                          -> { user: UserDTO | null }                   never 401
 *   PATCH  /api/me                  [auth]  UpdateMeBody -> UpdateMeResponse             changing email clears verification
 *                                                                                         and emails a confirmation link
 *   POST   /api/me/email/verify     [auth]  -> EmailVerifyResponse                       emails a confirmation link (rate-limited)
 *   GET    /api/me/email/confirm?token=     302 -> /dashboard/settings?email=verified|invalid
 *
 *   GET    /api/watches             [auth]  -> { watches: WatchDTO[] }                    newest first, excludes cancelled
 *   POST   /api/watches             [auth]  CreateWatchesBody -> { watches: WatchDTO[] }  idempotent per (user, variant)
 *   PATCH  /api/watches/:id         [auth]  UpdateWatchBody -> { watch: WatchDTO }        pause / resume / re-arm / price
 *   DELETE /api/watches/:id         [auth]  -> { ok: true }                               soft delete (status cancelled)
 *
 *   GET    /api/notifications       [auth]  ?cursor=<id> -> NotificationsPageDTO          in-app channel only, newest first
 *   POST   /api/notifications/read  [auth]  MarkReadBody -> { ok: true, unreadCount: number }
 *
 *   GET    /api/push/vapid                  -> { publicKey: string | null }
 *   POST   /api/push/subscribe      [auth]  PushSubscribeBody -> { ok: true }
 *   POST   /api/push/unsubscribe    [auth]  PushUnsubscribeBody -> { ok: true }
 *   POST   /api/telegram/link       [auth]  -> { url: string }                            t.me deep link; 503 CHANNEL_NOT_CONFIGURED if no bot
 *   POST   /api/telegram/unlink     [auth]  -> { user: UserDTO }
 *
 *   GET    /r/n/:notificationId             302 -> store (affiliate-wrapped); logs a click, marks in-app notification read
 *   GET    /r/p/:productId?s=<ClickSource>  302 -> store (affiliate-wrapped); logs a click
 *
 *   GET    /api/demo-store/products         -> { products: DemoProductDTO[] }
 *   GET    /api/demo-store/products/:id     -> DemoProductDTO                             what the demo adapter fetches
 *   PATCH  /api/demo-store/products/:id     DemoUpdateBody -> DemoProductDTO              toggles stock/price; triggers an immediate check
 *
 *   GET    /api/dev/outbox                  -> { items: OutboxItemDTO[] }                 404 in production; every channel's messages
 *   GET    /api/admin/stats         [admin] -> AdminStatsDTO
 *   POST   /api/admin/products/:id/check [admin] -> { ok: true }                         enqueue an immediate check
 *
 *   Launch mode (LAUNCH_MODE env, default "waitlist"): while in waitlist mode, resolving or watching
 *   a non-demo store is admin-only — everyone else gets 403 WAITLIST_ONLY (the UI turns that into a
 *   "join the waitlist" CTA with the link prefilled). The demo store works for everyone. The root
 *   layout passes { launchMode, waitlistGoal } to the client via AppConfig.
 *
 *   GET    /api/waitlist/stats              -> WaitlistStatsDTO                           public
 *   POST   /api/waitlist                    JoinWaitlistBody -> JoinWaitlistResponse      sets the WAITLIST_COOKIE
 *   GET    /api/waitlist/me                 -> { entry: WaitlistMeDTO | null }            from the cookie
 *   PATCH  /api/waitlist/me                 WaitlistSurveyBody -> { entry: WaitlistMeDTO } cookie required (401)
 *   DELETE /api/waitlist/me                 -> { ok: true }                               leave the waitlist; clears the cookie
 *   GET    /api/waitlist/claim?k=<token>    302 -> /waitlist                              the entry's private link: sets the cookie
 *   (A successful POST /api/auth/otp/verify also sets the waitlist cookie when that phone is on the waitlist,
 *    so "already on the list" on a new device can be recovered by logging in.)
 *   GET    /api/admin/waitlist      [admin] -> AdminWaitlistDTO
 *   GET    /api/admin/waitlist/export [admin] -> text/csv (all entries)
 *   POST   /api/admin/waitlist/:id/invite [admin] -> { ok: true }                         early access for that number
 */
import { z } from "zod";
import {
  SOLD_OUT_FREQUENCIES,
  WAITLIST_STORE_OPTIONS,
  WOULD_PAY_OPTIONS,
  type LaunchMode,
  type SoldOutFrequency,
  type WouldPay,
} from "@aagaya/shared";
import type {
  ClickSource,
  NotificationChannel,
  NotificationStatus,
  ProductStatus,
  StockEventType,
  StoreAdapterId,
  WatchStatus,
} from "@aagaya/shared";

export type { ClickSource, LaunchMode, SoldOutFrequency, WouldPay };

// ---------------------------------------------------------------- DTOs

export interface StoreDTO {
  slug: string;
  name: string;
  domain: string;
  adapter: StoreAdapterId;
  logoUrl: string | null;
  accentColor: string | null;
}

export interface VariantDTO {
  id: number;
  sizeLabel: string;
  /** What sets this size apart from the listing's other rows: its colour plus any other non-size option ("Almond Buff / Oversized"). */
  colorLabel: string | null;
  inStock: boolean;
  /** False if the size vanished from the listing (treated as out of stock). */
  isActive: boolean;
  stockQty: number | null;
  pricePaise: number | null;
  mrpPaise: number | null;
  restockCount: number;
  lastInStockAt: string | null;
  lastOutOfStockAt: string | null;
  /** Active watches on this size, for social proof ("12 people waiting"). */
  watcherCount: number;
}

export interface ProductSummaryDTO {
  id: number;
  title: string;
  brand: string | null;
  imageUrl: string | null;
  colorLabel: string | null;
  /** Canonical store URL (display only). */
  url: string;
  /** Tracking redirect to the store; use this for every "Buy" button. */
  buyUrl: string;
  pricePaise: number | null;
  mrpPaise: number | null;
  status: ProductStatus;
  store: StoreDTO;
  /** When we last checked the store for this listing. */
  lastCheckedAt: string | null;
}

export interface ProductDTO extends ProductSummaryDTO {
  /** Active watches across all sizes. */
  watcherCount: number;
  /** Sorted in store order (smallest size first). */
  variants: VariantDTO[];
}

export interface StockEventDTO {
  id: number;
  type: StockEventType;
  variantId: number | null;
  sizeLabel: string | null;
  oldPricePaise: number | null;
  newPricePaise: number | null;
  createdAt: string;
}

export interface ProductPageDTO {
  product: ProductDTO;
  /** Most recent first, max 50. */
  history: StockEventDTO[];
  restockInsight: {
    totalRestocks: number;
    lastRestockAt: string | null;
    /** Mean gap between consecutive restocks of any size, in days (1 decimal); null with < 2 restocks. */
    avgDaysBetweenRestocks: number | null;
  };
}

export interface UserDTO {
  id: string;
  /** null for guest accounts. */
  phone: string | null;
  /** Guest session from POST /api/auth/guest: can only watch demo-store products; in-app + push only. */
  isGuest: boolean;
  name: string | null;
  email: string | null;
  /** Email alerts are only sent to a confirmed address. */
  emailVerified: boolean;
  whatsappOptIn: boolean;
  emailOptIn: boolean;
  telegramLinked: boolean;
  telegramUsername: string | null;
  /** Number of browsers with web push enabled. */
  pushSubscriptions: number;
  isAdmin: boolean;
  /** Admin, or invited off the waitlist: may track real stores before launch. */
  earlyAccess: boolean;
  createdAt: string;
}

export interface WatchDTO {
  id: number;
  status: WatchStatus;
  maxPricePaise: number | null;
  createdAt: string;
  notifiedAt: string | null;
  notifyCount: number;
  product: ProductSummaryDTO;
  variant: VariantDTO;
}

export interface NotificationDTO {
  id: number;
  channel: NotificationChannel;
  status: NotificationStatus;
  title: string;
  body: string;
  /** Tracking redirect (/r/n/:id). */
  url: string | null;
  imageUrl: string | null;
  productId: number | null;
  createdAt: string;
  sentAt: string | null;
  readAt: string | null;
}

export interface NotificationsPageDTO {
  notifications: NotificationDTO[];
  unreadCount: number;
  /** Pass as ?cursor= to get older items; null when there are no more. */
  nextCursor: number | null;
}

export interface PublicStatsDTO {
  productsTracked: number;
  activeWatches: number;
  restocksDetected: number;
  alertsSent: number;
}

/** true = really delivered by that provider; false = messages land in the dev outbox only. */
export interface ChannelStatusDTO {
  /**
   * Login codes can actually be delivered (WhatsApp configured, or dev tools on). When false (pre-launch
   * production), offer the guest demo instead of OTP; admins read their code from the server log.
   */
  otp: boolean;
  whatsapp: boolean;
  telegram: boolean;
  email: boolean;
  webpush: boolean;
  telegramBotUsername: string | null;
}

export interface UpdateMeResponse {
  user: UserDTO;
  /** Only when the email changed, outside production, with email not configured: the confirmation link. */
  devVerifyUrl?: string;
}

export interface EmailVerifyResponse {
  ok: true;
  /** Only outside production when email isn't configured: the link that would have been emailed. */
  devVerifyUrl?: string;
}

export interface OtpRequestResponse {
  ok: true;
  /** Seconds before another code may be requested. */
  resendInSec: number;
  /** Only outside production when WhatsApp isn't configured, so the flow is testable locally. */
  devCode?: string;
}

export interface DemoSizeDTO {
  label: string;
  inStock: boolean;
  qty: number;
}

export interface DemoProductDTO {
  id: string;
  title: string;
  brand: string;
  imageUrl: string;
  colorLabel: string | null;
  pricePaise: number;
  mrpPaise: number;
  sizes: DemoSizeDTO[];
  /** Public demo listing URL (`${DEMO_STORE_BASE_URL}/demo-store/p/:id`): paste this into AaGaya. */
  url: string;
  updatedAt: string;
}

export interface OutboxItemDTO extends NotificationDTO {
  userPhone: string | null;
  provider: string | null;
  error: string | null;
  attempts: number;
}

export interface AdminStatsDTO {
  totals: {
    users: number;
    productsTracked: number;
    activeWatches: number;
    restocks24h: number;
    notificationsSent24h: number;
    clicks24h: number;
  };
  checks: { dueNow: number; failing: number; blocked: number; notFound: number };
  byStore: { slug: string; name: string; products: number; watchers: number; failing: number }[];
  byChannel: { channel: NotificationChannel; sent: number; failed: number; pending: number }[];
  topProducts: {
    id: number;
    title: string;
    imageUrl: string | null;
    storeName: string;
    watcherCount: number;
    restockCount: number;
  }[];
  recentFailures: {
    productId: number;
    title: string;
    storeName: string;
    lastError: string | null;
    consecutiveFailures: number;
    lastCheckedAt: string | null;
  }[];
  queues: { name: string; waiting: number; active: number; delayed: number; failed: number }[];
  /** Links pasted from stores we don't support yet: demand signal for which store to add next. */
  requestedStores: { domain: string; requests: number; lastRequestedAt: string }[];
}

// ---------------------------------------------------------------- waitlist

export interface WaitlistStatsDTO {
  total: number;
  goal: number;
  /** max(0, goal - total) */
  foundingSpotsLeft: number;
}

/** The visitor's own entry. Never exposes other people's data. */
export interface WaitlistMeDTO {
  /**
   * 1-based rank by score = id - WAITLIST_REFERRAL_BONUS * referralCount (ties: lower id first), so
   * referrals move you up and others' referrals can move you down. Unique per entry.
   */
  position: number;
  total: number;
  /** position <= goal */
  isFoundingMember: boolean;
  referralCode: string;
  /** `${APP_URL}/?ref=<code>` */
  referralUrl: string;
  referralCount: number;
  /** Rank by join order alone; `basePosition - position` is how far referrals actually moved you. */
  basePosition: number;
  /** Secret link that restores this entry on any device (`/api/waitlist/claim?k=…`). Show it only to the owner. */
  privateUrl: string;
  /** The link they're waiting for, if any. */
  wantedUrl: string | null;
  name: string | null;
  hasEmail: boolean;
  stores: string[];
  soldOutFrequency: SoldOutFrequency | null;
  wouldPay: WouldPay | null;
  /** True once all survey questions are answered. */
  surveyDone: boolean;
  joinedAt: string;
}

/**
 * "already_joined": that phone is on the list. The entry is only returned when the caller's cookie
 * belongs to it (so typing someone else's number reveals nothing).
 */
export interface JoinWaitlistResponse {
  status: "joined" | "already_joined";
  entry: WaitlistMeDTO | null;
}

export interface AdminWaitlistDTO {
  goal: number;
  totals: { total: number; today: number; last7d: number; viaReferral: number; invited: number; surveyed: number };
  /** Last 30 days, oldest first, IST dates (YYYY-MM-DD), zero-filled. */
  daily: { date: string; count: number }[];
  sources: { source: string; count: number }[];
  topReferrers: { id: number; name: string | null; phoneMasked: string; referralCount: number }[];
  stores: { store: string; label: string; supported: boolean; count: number }[];
  soldOutFrequency: { value: SoldOutFrequency; count: number }[];
  wouldPay: { value: WouldPay; count: number }[];
  /** Hosts of pasted "what are you waiting for" links, most requested first. */
  wantedDomains: { domain: string; count: number }[];
  /** Validation targets the founder agreed on; `actual` is a count or a 0–1 ratio per `kind`. */
  scorecard: { key: string; label: string; kind: "count" | "ratio"; target: number; actual: number; met: boolean }[];
  /** Newest 100. */
  recent: {
    id: number;
    name: string | null;
    phoneMasked: string;
    email: string | null;
    source: string;
    referralCount: number;
    position: number;
    wantedUrl: string | null;
    stores: string[];
    soldOutFrequency: SoldOutFrequency | null;
    wouldPay: WouldPay | null;
    createdAt: string;
    invitedAt: string | null;
  }[];
}

// ---------------------------------------------------------------- request bodies

export const ResolveBody = z.object({ url: z.string().trim().min(1).max(2000) });
export type ResolveBody = z.infer<typeof ResolveBody>;

export const OtpRequestBody = z.object({ phone: z.string().trim().min(6).max(20) });
export type OtpRequestBody = z.infer<typeof OtpRequestBody>;

export const OtpVerifyBody = z.object({
  phone: z.string().trim().min(6).max(20),
  code: z.string().regex(/^\d{6}$/),
});
export type OtpVerifyBody = z.infer<typeof OtpVerifyBody>;

/**
 * A size can be watched if it is out of stock, or (price alert) if maxPricePaise is set below its
 * current price. Re-posting an existing watch re-arms it (status -> active) and updates maxPricePaise.
 */
export const CreateWatchesBody = z.object({
  productId: z.number().int().positive(),
  variantIds: z.array(z.number().int().positive()).min(1).max(20),
  maxPricePaise: z.number().int().positive().nullable().optional(),
});
export type CreateWatchesBody = z.infer<typeof CreateWatchesBody>;

/** status "active" on a notified/paused watch re-arms it. */
export const UpdateWatchBody = z
  .object({
    status: z.enum(["active", "paused"]).optional(),
    maxPricePaise: z.number().int().positive().nullable().optional(),
  })
  .refine((b) => b.status !== undefined || b.maxPricePaise !== undefined, "nothing to update");
export type UpdateWatchBody = z.infer<typeof UpdateWatchBody>;

export const UpdateMeBody = z.object({
  name: z.string().trim().max(60).nullable().optional(),
  email: z.email().nullable().optional(),
  whatsappOptIn: z.boolean().optional(),
  emailOptIn: z.boolean().optional(),
});
export type UpdateMeBody = z.infer<typeof UpdateMeBody>;

export const PushSubscribeBody = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
export type PushSubscribeBody = z.infer<typeof PushSubscribeBody>;

export const PushUnsubscribeBody = z.object({ endpoint: z.string().min(1) });
export type PushUnsubscribeBody = z.infer<typeof PushUnsubscribeBody>;

export const MarkReadBody = z.union([
  z.object({ ids: z.array(z.number().int().positive()).min(1).max(200) }),
  z.object({ all: z.literal(true) }),
]);
export type MarkReadBody = z.infer<typeof MarkReadBody>;

export const DemoUpdateBody = z
  .object({
    /** Existing size labels only; unknown labels are rejected (sizes can't be added). */
    sizes: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(20),
          inStock: z.boolean(),
          qty: z.number().int().min(0).max(999).optional(),
        }),
      )
      .max(20)
      .optional(),
    pricePaise: z.number().int().positive().max(10_00_000_00).optional(),
  })
  .refine((b) => b.sizes !== undefined || b.pricePaise !== undefined, "nothing to update");
export type DemoUpdateBody = z.infer<typeof DemoUpdateBody>;

const UtmValue = z.string().trim().max(100);

export const JoinWaitlistBody = z.object({
  phone: z.string().trim().min(6).max(20),
  name: z.string().trim().max(60).optional(),
  email: z.email().max(200).optional(),
  /** Product link they're waiting for; any store (unsupported ones are demand signal). */
  wantedUrl: z.string().trim().max(2000).optional(),
  /** Referral code from ?ref= */
  ref: z.string().trim().max(32).optional(),
  utm: z.object({ source: UtmValue.optional(), medium: UtmValue.optional(), campaign: UtmValue.optional() }).optional(),
  /** Honeypot: real users never fill it; a non-empty value is silently treated as a bot. */
  website: z.string().max(200).optional(),
});
export type JoinWaitlistBody = z.infer<typeof JoinWaitlistBody>;

export const WaitlistSurveyBody = z
  .object({
    name: z.string().trim().max(60).nullable().optional(),
    email: z.email().max(200).nullable().optional(),
    stores: z.array(z.enum(WAITLIST_STORE_OPTIONS.map((o) => o.id) as [string, ...string[]])).max(16).optional(),
    soldOutFrequency: z.enum(SOLD_OUT_FREQUENCIES).optional(),
    wouldPay: z.enum(WOULD_PAY_OPTIONS).optional(),
    /** Replace the link they're waiting for (e.g. pasted on the not-live page after joining); null clears. */
    wantedUrl: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), "nothing to update");
export type WaitlistSurveyBody = z.infer<typeof WaitlistSurveyBody>;

// ---------------------------------------------------------------- errors

export type ApiErrorCode =
  | "BAD_REQUEST" // 400 body failed validation
  | "UNAUTHORIZED" // 401
  | "FORBIDDEN" // 403
  | "NOT_FOUND" // 404
  | "RATE_LIMITED" // 429
  | "INVALID_URL" // 400 no link found in the pasted text
  | "UNSUPPORTED_STORE" // 422 link is from a store we don't support (yet); the domain is recorded as demand
  | "PRODUCT_NOT_FOUND" // 404 store says the listing doesn't exist
  | "STORE_BLOCKED" // 503 store is blocking us right now; try again later
  | "UPSTREAM_ERROR" // 502 store fetch failed / unparseable
  | "NOT_WATCHABLE" // 422 size is in stock and no price target was given
  | "OTP_INVALID" // 400
  | "OTP_EXPIRED" // 400 expired or too many attempts; request a new code
  | "CHANNEL_NOT_CONFIGURED" // 503
  | "WAITLIST_ONLY" // 403 pre-launch: real stores are admin-only; join the waitlist
  | "INTERNAL"; // 500

export interface ApiError {
  error: { code: ApiErrorCode; message: string };
}
