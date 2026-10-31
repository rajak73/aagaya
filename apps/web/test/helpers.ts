import { NextRequest } from "next/server";
import {
  applySnapshot,
  eq,
  getDb,
  notifications,
  products,
  sql,
  stockEvents,
  stores,
  users,
  type Store,
} from "@aagaya/db";
import { SESSION_COOKIE, type StoreAdapterId } from "@aagaya/shared";
import type { ProductSnapshot } from "@aagaya/stores";
import type { UserDTO } from "@/lib/contracts";
import { createSession } from "@/server/auth";
import { getRedis } from "@/server/redis";

export const db = () => getDb();

export async function resetState() {
  await getDb().execute(sql`
    TRUNCATE clicks, notifications, watches, stock_events, variants, products, stores,
             otp_codes, sessions, telegram_link_tokens, push_subscriptions, users, demo_products,
             waitlist_entries
    RESTART IDENTITY CASCADE`);
  await getRedis().flushdb();
}

export async function makeStore(over: Partial<typeof stores.$inferInsert> = {}): Promise<Store> {
  const slug = over.slug ?? "teststore";
  const [s] = await getDb()
    .insert(stores)
    .values({ slug, name: "Test Store", adapter: "shopify", domain: `${slug}.example`, ...over })
    .returning();
  return s!;
}

/** sizes: label -> in stock? Price per size defaults to `price`. */
export function snapshot(
  externalId: string,
  sizes: Record<string, boolean>,
  opts: { price?: number; fetchedAt?: Date; title?: string; url?: string } = {},
): ProductSnapshot {
  const price = opts.price ?? 499_900;
  return {
    externalId,
    canonicalUrl: opts.url ?? `https://teststore.example/products/${externalId}`,
    title: opts.title ?? `Product ${externalId}`,
    brand: "Brand",
    imageUrl: `https://cdn.example/${externalId}.jpg`,
    colorLabel: "Black",
    currency: "INR",
    pricePaise: price,
    mrpPaise: price + 100_000,
    variants: Object.entries(sizes).map(([label, inStock], i) => ({
      externalId: `${externalId}-${label}`,
      sizeLabel: label,
      optionValues: { Size: label },
      inStock,
      stockQty: inStock ? 3 : 0,
      pricePaise: price,
      mrpPaise: price + 100_000,
      sortOrder: i,
    })),
    fetchedAt: opts.fetchedAt ?? new Date(),
  };
}

export async function makeProduct(store: Store, snap: ProductSnapshot) {
  const res = await applySnapshot(getDb(), { storeId: store.id, adapter: store.adapter as StoreAdapterId, snapshot: snap });
  const [p] = await getDb().select().from(products).where(eq(products.id, res.productId));
  const vs = await getDb().query.variants.findMany({ where: (v, { eq }) => eq(v.productId, res.productId) });
  const bySize = Object.fromEntries(vs.map((v) => [v.sizeLabel, v]));
  return { product: p!, variants: bySize, result: res };
}

export async function makeUser(phone = "+919812345678"): Promise<UserDTO & { token: string }> {
  const [u] = await getDb().insert(users).values({ phone }).returning();
  const s = await createSession(getDb(), { userId: u!.id, ip: null, userAgent: null });
  return { ...s.user, token: s.token };
}

export async function makeEvent(productId: number, variantId: number | null, type: "restock" | "price_drop" = "restock") {
  const [e] = await getDb().insert(stockEvents).values({ productId, variantId, type }).returning();
  return e!;
}

export async function makeNotification(over: Partial<typeof notifications.$inferInsert> & { userId: string }) {
  const [n] = await getDb()
    .insert(notifications)
    .values({ channel: "inapp", status: "sent", title: "Back in stock", body: "UK 9 is back", ...over })
    .returning();
  return n!;
}

/** A NextRequest as the browser would send it (same-origin JSON), optionally logged in. */
export function request(
  url: string,
  init: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {},
): NextRequest {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (init.token) headers.set("cookie", `${SESSION_COOKIE}=${init.token}`);
  return new NextRequest(new URL(url, "http://app.test"), {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body),
  });
}

export const idCtx = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
