// Every DB row -> API DTO conversion lives here, so the wire format is defined in one place.
import {
  displayColor,
  getEnv,
  productRedirectPath,
  SOLD_OUT_FREQUENCIES,
  WOULD_PAY_OPTIONS,
  type SoldOutFrequency,
  type WouldPay,
} from "@aagaya/shared";
import { signedNotificationPath } from "@aagaya/shared/signing";
import type {
  DemoProduct,
  Notification,
  Product,
  StockEvent,
  Store,
  User,
  Variant,
  WaitlistEntry,
  Watch,
} from "@aagaya/db";
import type {
  DemoProductDTO,
  NotificationDTO,
  OutboxItemDTO,
  ProductDTO,
  ProductSummaryDTO,
  StockEventDTO,
  StoreDTO,
  UserDTO,
  VariantDTO,
  WaitlistMeDTO,
  WatchDTO,
} from "@/lib/contracts";
import { appUrl, demoStoreBaseUrl, isAdminPhone, waitlistGoal } from "./config";

export type BuySource = Parameters<typeof productRedirectPath>[1];

export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export function toStoreDTO(s: Store): StoreDTO {
  return {
    slug: s.slug,
    name: s.name,
    domain: s.domain,
    adapter: s.adapter,
    logoUrl: s.logoUrl,
    accentColor: s.accentColor,
  };
}

export function toVariantDTO(v: Variant, watcherCount: number): VariantDTO {
  return {
    id: v.id,
    sizeLabel: v.sizeLabel,
    colorLabel: displayColor(null, v),
    inStock: v.inStock,
    isActive: v.isActive,
    stockQty: v.stockQty,
    pricePaise: v.pricePaise,
    mrpPaise: v.mrpPaise,
    restockCount: v.restockCount,
    lastInStockAt: iso(v.lastInStockAt),
    lastOutOfStockAt: iso(v.lastOutOfStockAt),
    watcherCount,
  };
}

export const buyUrl = (productId: number, source: BuySource) => `${appUrl()}${productRedirectPath(productId, source)}`;

export function toProductSummaryDTO(p: Product, store: Store, source: BuySource): ProductSummaryDTO {
  return {
    id: p.id,
    title: p.title,
    brand: p.brand,
    imageUrl: p.imageUrl,
    colorLabel: p.colorLabel,
    url: p.url,
    buyUrl: buyUrl(p.id, source),
    pricePaise: p.pricePaise,
    mrpPaise: p.mrpPaise,
    status: p.status,
    store: toStoreDTO(store),
    lastCheckedAt: iso(p.lastCheckedAt),
  };
}

/** Store order: smallest size first. */
export const byStoreOrder = (a: Variant, b: Variant) => a.sortOrder - b.sortOrder || a.id - b.id;

export function toProductDTO(
  p: Product,
  store: Store,
  variants: Variant[],
  watchersByVariant: ReadonlyMap<number, number>,
  source: BuySource,
): ProductDTO {
  const vs = [...variants].sort(byStoreOrder).map((v) => toVariantDTO(v, watchersByVariant.get(v.id) ?? 0));
  return {
    ...toProductSummaryDTO(p, store, source),
    watcherCount: vs.reduce((sum, v) => sum + v.watcherCount, 0),
    variants: vs,
  };
}

export function toStockEventDTO(e: StockEvent, sizeLabel: string | null): StockEventDTO {
  return {
    id: e.id,
    type: e.type,
    variantId: e.variantId,
    sizeLabel,
    oldPricePaise: e.oldPricePaise,
    newPricePaise: e.newPricePaise,
    createdAt: e.createdAt.toISOString(),
  };
}

export function toUserDTO(u: User, pushSubscriptions: number, invited: boolean): UserDTO {
  const isAdmin = isAdminPhone(u.phone);
  return {
    id: u.id,
    phone: u.phone,
    isGuest: u.phone === null,
    name: u.name,
    email: u.email,
    emailVerified: u.email !== null && u.emailVerifiedAt !== null,
    whatsappOptIn: u.whatsappOptIn,
    emailOptIn: u.emailOptIn,
    telegramLinked: u.telegramChatId !== null,
    telegramUsername: u.telegramUsername,
    pushSubscriptions,
    // Live from ADMIN_PHONES, never the stored flag: removing a number revokes access immediately.
    isAdmin,
    earlyAccess: isAdmin || invited,
    createdAt: u.createdAt.toISOString(),
  };
}

export function toWatchDTO(w: Watch, product: ProductSummaryDTO, variant: VariantDTO): WatchDTO {
  return {
    id: w.id,
    status: w.status,
    maxPricePaise: w.maxPricePaise,
    createdAt: w.createdAt.toISOString(),
    notifiedAt: iso(w.notifiedAt),
    notifyCount: w.notifyCount,
    product,
    variant,
  };
}

export function toNotificationDTO(n: Notification): NotificationDTO {
  return {
    id: n.id,
    channel: n.channel,
    status: n.status,
    title: n.title,
    body: n.body,
    // The worker stores the tracking link; fall back to it for rows written without one.
    url: n.url ?? (n.productId !== null ? signedNotificationPath(n.id, getEnv().SESSION_SECRET) : null),
    imageUrl: n.imageUrl,
    productId: n.productId,
    createdAt: n.createdAt.toISOString(),
    sentAt: iso(n.sentAt),
    readAt: iso(n.readAt),
  };
}

export function toOutboxItemDTO(n: Notification, userPhone: string | null): OutboxItemDTO {
  return { ...toNotificationDTO(n), userPhone, provider: n.provider, error: n.error, attempts: n.attempts };
}

const absolute = (base: string, pathOrUrl: string) => (pathOrUrl.startsWith("/") ? `${base}${pathOrUrl}` : pathOrUrl);

export function toDemoProductDTO(d: DemoProduct): DemoProductDTO {
  const base = demoStoreBaseUrl();
  return {
    id: d.id,
    title: d.title,
    brand: d.brand,
    // Absolute, like a real store's CDN URL, so it also works inside WhatsApp / push / email.
    imageUrl: absolute(base, d.imageUrl),
    colorLabel: d.colorLabel,
    pricePaise: d.pricePaise,
    mrpPaise: d.mrpPaise,
    sizes: d.sizes.map((s) => ({ label: s.label, inStock: s.inStock, qty: s.qty })),
    url: `${base}/demo-store/p/${encodeURIComponent(d.id)}`,
    updatedAt: d.updatedAt.toISOString(),
  };
}

const oneOf = <T extends string>(options: readonly T[], v: string | null): T | null =>
  v !== null && (options as readonly string[]).includes(v) ? (v as T) : null;

export const asSoldOutFrequency = (v: string | null) => oneOf<SoldOutFrequency>(SOLD_OUT_FREQUENCIES, v);
export const asWouldPay = (v: string | null) => oneOf<WouldPay>(WOULD_PAY_OPTIONS, v);

/** Every survey question answered. Mirrors the admin "surveyed" count. */
export const isSurveyDone = (e: Pick<WaitlistEntry, "stores" | "soldOutFrequency" | "wouldPay">) =>
  e.stores.length > 0 && e.soldOutFrequency !== null && e.wouldPay !== null;

export const waitlistReferralUrl = (code: string) => `${appUrl()}/?ref=${encodeURIComponent(code)}`;

/** Values computed by the caller (see waitlist.ts): ranks, list size and the signed private link. */
export interface WaitlistComputed {
  position: number;
  basePosition: number;
  total: number;
  privateUrl: string;
}

export function toWaitlistMeDTO(e: WaitlistEntry, c: WaitlistComputed): WaitlistMeDTO {
  return {
    position: c.position,
    total: c.total,
    isFoundingMember: c.position <= waitlistGoal(),
    referralCode: e.referralCode,
    referralUrl: waitlistReferralUrl(e.referralCode),
    referralCount: e.referralCount,
    basePosition: c.basePosition,
    privateUrl: c.privateUrl,
    wantedUrl: e.wantedUrl,
    name: e.name,
    hasEmail: e.email !== null,
    stores: e.stores,
    soldOutFrequency: asSoldOutFrequency(e.soldOutFrequency),
    wouldPay: asWouldPay(e.wouldPay),
    surveyDone: isSurveyDone(e),
    joinedAt: e.createdAt.toISOString(),
  };
}
