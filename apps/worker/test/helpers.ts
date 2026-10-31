import { setTimeout as sleep } from "node:timers/promises";
import { Redis } from "ioredis";
import {
  applySnapshot,
  createDb,
  eq,
  pushSubscriptions,
  refreshWatcherCount,
  sql,
  stores,
  users,
  variants,
  watches,
  type Database,
  type Store,
} from "@aagaya/db";
import type { Logger, StoreAdapterId } from "@aagaya/shared";
import { StoreFetchError, type ProductSnapshot } from "@aagaya/stores";
import type { ChannelPolicy } from "../src/channels";
import type { WorkerConfig } from "../src/config";
import type { FetchProductFn } from "../src/jobs/check";

export function testDb() {
  const url = process.env.DATABASE_URL!;
  if (!new URL(url).pathname.includes("test")) throw new Error(`refusing to run destructive tests against ${url}`);
  return createDb(url, { max: 10 });
}

export async function resetDb(db: Database): Promise<void> {
  await db.execute(sql`
    TRUNCATE clicks, notifications, watches, push_subscriptions, telegram_link_tokens, sessions, otp_codes,
             stock_events, variants, products, users, stores, demo_products
    RESTART IDENTITY CASCADE
  `);
}

export function testRedis(): Redis {
  const url = process.env.REDIS_URL!;
  if (!/\/[1-9]\d*$/.test(url)) throw new Error(`refusing to use Redis DB 0 in tests (${url})`);
  return new Redis(url, { maxRetriesPerRequest: null });
}

export const uniquePrefix = (name: string) => `aagaya-test-${name}-${process.pid}-${Date.now().toString(36)}`;

export async function clearPrefix(redis: Redis, prefix: string): Promise<void> {
  let cursor = "0";
  do {
    const [next, keys] = await redis.scan(cursor, "MATCH", `${prefix}:*`, "COUNT", 1000);
    cursor = next;
    if (keys.length) await redis.del(...keys);
  } while (cursor !== "0");
}

/** Logger that records lines (and echoes errors so unexpected failures are visible). */
export function memoryLogger(): Logger & { lines: string[] } {
  const lines: string[] = [];
  const make = (scope: string): Logger => {
    const at =
      (level: string) =>
      (msg: string, data?: Record<string, unknown>) => {
        const line = `${level} [${scope}] ${msg}${data ? ` ${JSON.stringify(data, (_k, v) => (v instanceof Error ? v.message : v))}` : ""}`;
        lines.push(line);
        if (level === "error" && process.env.TEST_VERBOSE) console.error(line);
      };
    return { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error"), child: (s) => make(`${scope}:${s}`) };
  };
  return Object.assign(make("test"), { lines });
}

export const TEST_LINK_SECRET = "test-link-secret-test-link-secret-0000";

export const testConfig = (over: Partial<WorkerConfig> = {}): WorkerConfig => ({
  production: false,
  adminPhones: new Set<string>(),
  appUrl: "http://localhost:3000",
  linkSecret: TEST_LINK_SECRET,
  demoStoreBaseUrl: "http://localhost:3000",
  whatsapp: null,
  telegram: null,
  email: null,
  webpush: null,
  ...over,
});

/** Development policy: every channel allowed (unconfigured ones use the dev outbox). */
export const DEV_CHANNELS: ChannelPolicy = {
  production: false,
  configured: { whatsapp: false, telegram: false, email: false, webpush: false },
};

export async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs = 15_000, what = "condition"): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await sleep(50);
  }
  throw new Error(`timed out waiting for ${what}`);
}

// ---------------------------------------------------------------- fixtures

export async function createStore(
  db: Database,
  adapter: StoreAdapterId = "demo",
  over: Partial<typeof stores.$inferInsert> = {},
): Promise<Store> {
  const [s] = await db
    .insert(stores)
    .values({ slug: adapter, name: adapter === "demo" ? "Demo Store" : adapter[0]!.toUpperCase() + adapter.slice(1), adapter, domain: `${adapter}.test`, ...over })
    .returning();
  return s!;
}

export interface FakeSize {
  label: string;
  inStock: boolean;
  pricePaise?: number;
}

export interface SnapOpts {
  title?: string;
  brand?: string;
  colorLabel?: string;
  pricePaise?: number;
  mrpPaise?: number;
  imageUrl?: string;
}

export function makeSnapshot(externalId: string, sizes: FakeSize[], o: SnapOpts = {}): ProductSnapshot {
  const price = o.pricePaise ?? 429_900;
  return {
    externalId,
    canonicalUrl: `https://store.test/p/${externalId}`,
    title: o.title ?? "Court Classic Lo 'Masala'",
    brand: o.brand ?? "Gully Sole",
    imageUrl: o.imageUrl ?? "https://cdn.store.test/masala.jpg",
    colorLabel: o.colorLabel ?? "Turmeric / White",
    currency: "INR",
    pricePaise: price,
    mrpPaise: o.mrpPaise ?? price,
    variants: sizes.map((s, i) => ({
      externalId: `${externalId}-${s.label.replace(/\s+/g, "")}`,
      sizeLabel: s.label,
      optionValues: { Size: s.label },
      inStock: s.inStock,
      pricePaise: s.pricePaise ?? price,
      mrpPaise: o.mrpPaise ?? price,
      sortOrder: i,
    })),
    fetchedAt: new Date(),
  };
}

/** In-memory store: mutable listings, per-listing fetch counter, injectable failures. */
export class FakeStore {
  private readonly listings = new Map<string, { sizes: FakeSize[]; opts: SnapOpts }>();
  readonly calls = new Map<string, number>();
  readonly failures = new Map<string, Error>();

  put(externalId: string, sizes: FakeSize[], opts: SnapOpts = {}): ProductSnapshot {
    this.listings.set(externalId, { sizes: sizes.map((s) => ({ ...s })), opts });
    return makeSnapshot(externalId, sizes, opts);
  }

  setSize(externalId: string, label: string, patch: Partial<FakeSize>): void {
    const l = this.listings.get(externalId)!;
    l.sizes = l.sizes.map((s) => (s.label === label ? { ...s, ...patch } : s));
  }

  fetch: FetchProductFn = async (parsed) => {
    this.calls.set(parsed.externalId, (this.calls.get(parsed.externalId) ?? 0) + 1);
    const fail = this.failures.get(parsed.externalId);
    if (fail) throw fail;
    const l = this.listings.get(parsed.externalId);
    if (!l) throw new StoreFetchError("not_found", `no listing ${parsed.externalId}`, { httpStatus: 404 });
    return makeSnapshot(parsed.externalId, l.sizes, l.opts);
  };
}

/** Create a listing the way the web app does (applySnapshot) and return its size ids by label. */
export async function createListing(
  db: Database,
  store: Store,
  fake: FakeStore,
  externalId: string,
  sizes: FakeSize[],
  opts: SnapOpts = {},
): Promise<{ productId: number; sizeIds: Record<string, number> }> {
  const snap = fake.put(externalId, sizes, opts);
  const res = await applySnapshot(db, { storeId: store.id, adapter: store.adapter, snapshot: snap });
  const rows = await db.select().from(variants).where(eq(variants.productId, res.productId));
  return { productId: res.productId, sizeIds: Object.fromEntries(rows.map((v) => [v.sizeLabel, v.id])) };
}

let phoneSeq = 0;
export interface UserOpts {
  phone?: string | null;
  whatsappOptIn?: boolean;
  email?: string | null;
  emailOptIn?: boolean;
  /** Whether the email address is confirmed. Default: true when an email is given. */
  emailVerified?: boolean;
  telegramChatId?: string | null;
  name?: string | null;
  pushEndpoints?: number;
}

export async function createUser(db: Database, o: UserOpts = {}): Promise<string> {
  const n = ++phoneSeq;
  const [u] = await db
    .insert(users)
    .values({
      phone: o.phone === undefined ? `+9190000${String(n).padStart(5, "0")}` : o.phone,
      whatsappOptIn: o.whatsappOptIn ?? true,
      email: o.email ?? null,
      emailOptIn: o.emailOptIn ?? false,
      emailVerifiedAt: (o.emailVerified ?? Boolean(o.email)) ? new Date() : null,
      telegramChatId: o.telegramChatId ?? null,
      name: o.name ?? null,
    })
    .returning({ id: users.id });
  for (let i = 0; i < (o.pushEndpoints ?? 0); i++) {
    await db.insert(pushSubscriptions).values({
      userId: u!.id,
      endpoint: `https://push.test/${u!.id}/${i}`,
      p256dh: "BPkey",
      auth: "authkey",
    });
  }
  return u!.id;
}

export async function addWatches(
  db: Database,
  rows: { userId: string; productId: number; variantId: number; maxPricePaise?: number | null }[],
): Promise<number[]> {
  if (!rows.length) return [];
  const inserted = await db
    .insert(watches)
    .values(rows.map((r) => ({ ...r, maxPricePaise: r.maxPricePaise ?? null })))
    .returning({ id: watches.id });
  for (const productId of new Set(rows.map((r) => r.productId))) await refreshWatcherCount(db, productId);
  return inserted.map((w) => w.id);
}

/** Make listings due right now (as if their interval elapsed). */
export async function makeDue(db: Database): Promise<void> {
  await db.execute(sql`UPDATE products SET next_check_at = now() - interval '1 second'`);
}
