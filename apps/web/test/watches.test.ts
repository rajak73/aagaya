import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, products, sql, variants, watches } from "@aagaya/db";
import { DELETE as deleteRoute, PATCH as patchRoute } from "@/app/api/watches/[id]/route";
import { GET as listRoute, POST as createRoute } from "@/app/api/watches/route";
import type { UserDTO } from "@/lib/contracts";
import { colorGroups, variantLabel } from "@/lib/product";
import { AppError } from "@/server/errors";
import { getProductPage } from "@/server/products";
import { createWatches, deleteWatch, listWatches, updateWatch } from "@/server/watches";
import { db, idCtx, makeProduct, makeStore, makeUser, request, resetState, snapshot } from "./helpers";

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof AppError ? e.code : String(e);
  }
}

const watcherCount = async (productId: number) =>
  (await db().select({ n: products.watcherCount }).from(products).where(eq(products.id, productId)))[0]!.n;

let alice: UserDTO & { token: string };
let bob: UserDTO & { token: string };
let fixture: Awaited<ReturnType<typeof makeProduct>>;

beforeEach(async () => {
  await resetState();
  const store = await makeStore();
  // S in stock at ₹4,999; M and L sold out
  fixture = await makeProduct(store, snapshot("tee", { S: true, M: false, L: false }));
  alice = await makeUser("+919800000001");
  bob = await makeUser("+919800000002");
});

describe("create", () => {
  it("watches sold-out sizes and keeps products.watcher_count in step", async () => {
    const { product, variants } = fixture;
    const created = await createWatches(db(), alice, { productId: product.id, variantIds: [variants.L!.id, variants.M!.id] });

    // returned in store size order, not request order
    expect(created.map((w) => w.variant.sizeLabel)).toEqual(["M", "L"]);
    expect(created[0]).toMatchObject({
      status: "active",
      maxPricePaise: null,
      notifiedAt: null,
      notifyCount: 0,
      product: { id: product.id, buyUrl: `http://app.test/r/p/${product.id}?s=dashboard`, store: { slug: "teststore" } },
      variant: { id: variants.M!.id, inStock: false, watcherCount: 1 },
    });
    expect(Object.keys(created[0]!).sort()).toEqual(
      ["id", "status", "maxPricePaise", "createdAt", "notifiedAt", "notifyCount", "product", "variant"].sort(),
    );
    expect(await watcherCount(product.id)).toBe(2);
  });

  it("an in-stock size needs a price target below the current price", async () => {
    const { product, variants } = fixture;
    const base = { productId: product.id, variantIds: [variants.S!.id] };
    expect(await codeOf(createWatches(db(), alice, base))).toBe("NOT_WATCHABLE");
    expect(await codeOf(createWatches(db(), alice, { ...base, maxPricePaise: 499_900 }))).toBe("NOT_WATCHABLE");
    const [w] = await createWatches(db(), alice, { ...base, maxPricePaise: 399_900 });
    expect(w).toMatchObject({ status: "active", maxPricePaise: 399_900 });
    // one unwatchable size fails the whole request
    expect(await codeOf(createWatches(db(), bob, { productId: product.id, variantIds: [variants.M!.id, variants.S!.id] }))).toBe(
      "NOT_WATCHABLE",
    );
    expect(await db().select().from(watches).where(eq(watches.userId, bob.id))).toHaveLength(0);
  });

  it("rejects sizes of another product and unknown products", async () => {
    const other = await makeProduct(await makeStore({ slug: "other" }), snapshot("cap", { One: false }));
    expect(
      await codeOf(createWatches(db(), alice, { productId: fixture.product.id, variantIds: [other.variants.One!.id] })),
    ).toBe("BAD_REQUEST");
    expect(await codeOf(createWatches(db(), alice, { productId: 999_999, variantIds: [fixture.variants.M!.id] }))).toBe(
      "NOT_FOUND",
    );
  });

  it("is idempotent per (user, variant) and re-arms notified / cancelled watches", async () => {
    const { product, variants } = fixture;
    const input = { productId: product.id, variantIds: [variants.M!.id, variants.M!.id] };
    const [a] = await createWatches(db(), alice, input);
    const [b] = await createWatches(db(), alice, input);
    expect(b!.id).toBe(a!.id);
    expect(await db().select().from(watches)).toHaveLength(1);

    await db().update(watches).set({ status: "notified", notifyCount: 1, maxPricePaise: 100 });
    await refreshCount(product.id);
    expect(await watcherCount(product.id)).toBe(0);
    const [rearmed] = await createWatches(db(), alice, { productId: product.id, variantIds: [variants.M!.id] });
    expect(rearmed).toMatchObject({ id: a!.id, status: "active", notifyCount: 1, maxPricePaise: 100 }); // omitted price kept
    expect(await watcherCount(product.id)).toBe(1);

    const [cleared] = await createWatches(db(), alice, { ...input, maxPricePaise: null });
    expect(cleared!.maxPricePaise).toBeNull();

    await deleteWatch(db(), alice, a!.id);
    const [revived] = await createWatches(db(), alice, input);
    expect(revived).toMatchObject({ id: a!.id, status: "active" });
  });

  it("counts watchers per size across users (social proof)", async () => {
    const { product, variants } = fixture;
    await createWatches(db(), alice, { productId: product.id, variantIds: [variants.M!.id, variants.L!.id] });
    await createWatches(db(), bob, { productId: product.id, variantIds: [variants.M!.id] });
    const list = await listWatches(db(), bob);
    expect(list).toHaveLength(1);
    expect(list[0]!.variant.watcherCount).toBe(2);
    const counts = Object.fromEntries((await listWatches(db(), alice)).map((w) => [w.variant.sizeLabel, w.variant.watcherCount]));
    expect(counts).toEqual({ M: 2, L: 1 });
    expect(await watcherCount(product.id)).toBe(3);
  });
});

async function refreshCount(productId: number) {
  await db().execute(sql`UPDATE products SET watcher_count = (SELECT count(*) FROM watches WHERE product_id = ${productId} AND status = 'active') WHERE id = ${productId}`);
}

describe("multi-colour listings", () => {
  it("tell same-size rows apart by colour, so a watch targets one colour's size", async () => {
    const store = await makeStore({ slug: "hoodies" });
    const rows = ["Black", "Almond Buff"].flatMap((color) => ["S", "M"].map((size) => ({ color, size })));
    const { product } = await makeProduct(store, {
      ...snapshot("hoodie", {}),
      colorLabel: null,
      variants: rows.map(({ color, size }, i) => ({
        externalId: `${color}-${size}`,
        sizeLabel: size,
        colorLabel: color,
        optionValues: { Color: color, Size: size },
        inStock: false,
        pricePaise: 199_900,
        mrpPaise: 199_900,
        sortOrder: i,
      })),
    });
    const groups = colorGroups((await getProductPage(db(), product.id))!.product.variants);
    expect(groups.map((g) => [g.color, g.variants.map((v) => v.sizeLabel)])).toEqual([
      ["Black", ["S", "M"]],
      ["Almond Buff", ["S", "M"]],
    ]);

    const [w] = await createWatches(db(), alice, { productId: product.id, variantIds: [groups[1]!.variants[1]!.id] });
    expect(variantLabel(w!.variant, w!.product.colorLabel)).toBe("M · Almond Buff");

    // Single-colour listings read exactly as before.
    const tee = (await getProductPage(db(), fixture.product.id))!.product;
    expect(colorGroups(tee.variants)).toEqual([{ color: null, variants: tee.variants }]);
    expect(variantLabel(tee.variants[1]!, tee.colorLabel)).toBe("M");
  });
});

describe("update / delete", () => {
  it("pause, resume and price changes update watcher_count in the same transaction", async () => {
    const { product, variants } = fixture;
    const [w] = await createWatches(db(), alice, { productId: product.id, variantIds: [variants.M!.id] });
    const paused = await updateWatch(db(), alice, w!.id, { status: "paused" });
    expect(paused.status).toBe("paused");
    expect(await watcherCount(product.id)).toBe(0);

    const resumed = await updateWatch(db(), alice, w!.id, { status: "active", maxPricePaise: 300_000 });
    expect(resumed).toMatchObject({ status: "active", maxPricePaise: 300_000 });
    expect(await watcherCount(product.id)).toBe(1);
  });

  it("delete is a soft delete, hidden from the list, and repeatable", async () => {
    const { product, variants } = fixture;
    const [w] = await createWatches(db(), alice, { productId: product.id, variantIds: [variants.M!.id] });
    await deleteWatch(db(), alice, w!.id);
    await deleteWatch(db(), alice, w!.id);
    const [row] = await db().select().from(watches);
    expect(row!.status).toBe("cancelled");
    expect(await listWatches(db(), alice)).toEqual([]);
    expect(await watcherCount(product.id)).toBe(0);
    expect(await codeOf(updateWatch(db(), alice, w!.id, { status: "active" }))).toBe("NOT_FOUND");
  });

  it("someone else's watch is a 404 and stays untouched", async () => {
    const { product, variants } = fixture;
    const [w] = await createWatches(db(), alice, { productId: product.id, variantIds: [variants.M!.id] });
    expect(await codeOf(updateWatch(db(), bob, w!.id, { status: "paused" }))).toBe("NOT_FOUND");
    expect(await codeOf(deleteWatch(db(), bob, w!.id))).toBe("NOT_FOUND");
    const [row] = await db().select().from(watches);
    expect(row!.status).toBe("active");
  });

  it("lists newest first", async () => {
    const { product, variants } = fixture;
    const [m] = await createWatches(db(), alice, { productId: product.id, variantIds: [variants.M!.id] });
    await db().update(watches).set({ createdAt: sql`now() - interval '1 hour'` }).where(eq(watches.id, m!.id));
    const [l] = await createWatches(db(), alice, { productId: product.id, variantIds: [variants.L!.id] });
    expect((await listWatches(db(), alice)).map((w) => w.id)).toEqual([l!.id, m!.id]);
  });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const setStock = (variantId: number, inStock: boolean) =>
  db().update(variants).set({ inStock }).where(eq(variants.id, variantId));

describe("watchability on update (resume / re-arm / price)", () => {
  it("resuming or re-arming an in-stock size without a target below the price is NOT_WATCHABLE", async () => {
    const { product, variants: v } = fixture;
    const [w] = await createWatches(db(), alice, { productId: product.id, variantIds: [v.M!.id] });
    await updateWatch(db(), alice, w!.id, { status: "paused" });
    await setStock(v.M!.id, true);

    expect(await codeOf(updateWatch(db(), alice, w!.id, { status: "active" }))).toBe("NOT_WATCHABLE");
    expect(await codeOf(updateWatch(db(), alice, w!.id, { status: "active", maxPricePaise: 499_900 }))).toBe("NOT_WATCHABLE");
    const [row] = await db().select().from(watches).where(eq(watches.id, w!.id));
    expect(row!.status).toBe("paused");
    expect(await watcherCount(product.id)).toBe(0);

    // a target below today's ₹4,999 makes it a price-drop watch
    expect(await updateWatch(db(), alice, w!.id, { status: "active", maxPricePaise: 399_900 })).toMatchObject({ status: "active" });

    // a notified watch on a size that's back in stock: "watch again" is refused too
    await db().update(watches).set({ status: "notified", maxPricePaise: null }).where(eq(watches.id, w!.id));
    expect(await codeOf(updateWatch(db(), alice, w!.id, { status: "active" }))).toBe("NOT_WATCHABLE");
    // ...but once it sells out again, it can be re-armed
    await setStock(v.M!.id, false);
    expect(await updateWatch(db(), alice, w!.id, { status: "active" })).toMatchObject({ status: "active" });
    // pausing never needs the rule
    await setStock(v.M!.id, true);
    expect(await updateWatch(db(), alice, w!.id, { status: "paused" })).toMatchObject({ status: "paused" });
  });

  it("raising the target to at/above the price of an in-stock size is NOT_WATCHABLE", async () => {
    const { product, variants: v } = fixture;
    const [w] = await createWatches(db(), alice, { productId: product.id, variantIds: [v.S!.id], maxPricePaise: 399_900 });
    expect(await codeOf(updateWatch(db(), alice, w!.id, { maxPricePaise: 500_000 }))).toBe("NOT_WATCHABLE");
    expect(await codeOf(updateWatch(db(), alice, w!.id, { maxPricePaise: null }))).toBe("NOT_WATCHABLE");
    expect(await updateWatch(db(), alice, w!.id, { maxPricePaise: 450_000 })).toMatchObject({ maxPricePaise: 450_000 });
    const res = await patchRoute(
      request(`/api/watches/${w!.id}`, { method: "PATCH", token: alice.token, body: { maxPricePaise: null } }),
      idCtx(w!.id),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("NOT_WATCHABLE");
  });

  /** Hold the listing's row lock (as a store check does) while it flips M in stock. */
  async function concurrentRestock(productId: number, variantId: number, during: () => Promise<unknown>) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const holding = new Promise<void>((r) => (locked = r));
    const check = db().transaction(async (tx) => {
      await tx.select({ id: products.id }).from(products).where(eq(products.id, productId)).for("update");
      await tx.update(variants).set({ inStock: true }).where(eq(variants.id, variantId));
      locked();
      await gate;
    });
    await holding;
    const pending = codeOf(during());
    await sleep(150); // it must be waiting on the lock, not reading the pre-restock state
    release();
    await check;
    return pending;
  }

  it("create waits for the listing lock, so it can't watch a size a concurrent check just restocked", async () => {
    const { product, variants: v } = fixture;
    const outcome = await concurrentRestock(product.id, v.M!.id, () =>
      createWatches(db(), alice, { productId: product.id, variantIds: [v.M!.id] }),
    );
    expect(outcome).toBe("NOT_WATCHABLE");
    expect(await db().select().from(watches)).toHaveLength(0);
  });

  it("resume waits for the listing lock too", async () => {
    const { product, variants: v } = fixture;
    const [w] = await createWatches(db(), alice, { productId: product.id, variantIds: [v.M!.id] });
    await updateWatch(db(), alice, w!.id, { status: "paused" });
    const outcome = await concurrentRestock(product.id, v.M!.id, () => updateWatch(db(), alice, w!.id, { status: "active" }));
    expect(outcome).toBe("NOT_WATCHABLE");
  });

  it("concurrent create/pause/delete on one listing keep watcher_count exact (no deadlocks)", async () => {
    const { product, variants: v } = fixture;
    const [a] = await createWatches(db(), alice, { productId: product.id, variantIds: [v.M!.id] });
    const [b] = await createWatches(db(), bob, { productId: product.id, variantIds: [v.L!.id] });
    await Promise.all([
      updateWatch(db(), alice, a!.id, { status: "paused" }),
      deleteWatch(db(), bob, b!.id),
      createWatches(db(), alice, { productId: product.id, variantIds: [v.L!.id] }),
      createWatches(db(), bob, { productId: product.id, variantIds: [v.M!.id] }),
      updateWatch(db(), alice, a!.id, { maxPricePaise: 100 }),
    ]);
    const [{ n } = { n: -1 }] = await db()
      .select({ n: sql<number>`count(*)::int` })
      .from(watches)
      .where(and(eq(watches.productId, product.id), eq(watches.status, "active")));
    expect(await watcherCount(product.id)).toBe(n);
  });
});

describe("watch routes", () => {
  // The fixture is a real (non-demo) store watched by a non-admin: launch gating is covered in launch.test.ts.
  beforeEach(() => {
    vi.stubEnv("LAUNCH_MODE", "open");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("require a session", async () => {
    const res = await listRoute(request("/api/watches"), undefined);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: "UNAUTHORIZED", message: expect.any(String) } });
  });

  it("create -> 200, NOT_WATCHABLE -> 422, bad body -> 400, foreign id -> 404", async () => {
    const { product, variants } = fixture;
    const ok = await createRoute(
      request("/api/watches", { method: "POST", token: alice.token, body: { productId: product.id, variantIds: [variants.M!.id] } }),
      undefined,
    );
    expect(ok.status).toBe(200);
    const { watches: created } = await ok.json();

    const notWatchable = await createRoute(
      request("/api/watches", { method: "POST", token: alice.token, body: { productId: product.id, variantIds: [variants.S!.id] } }),
      undefined,
    );
    expect(notWatchable.status).toBe(422);
    expect((await notWatchable.json()).error.code).toBe("NOT_WATCHABLE");

    const bad = await createRoute(request("/api/watches", { method: "POST", token: alice.token, body: { productId: "x" } }), undefined);
    expect(bad.status).toBe(400);

    const foreign = await patchRoute(
      request(`/api/watches/${created[0].id}`, { method: "PATCH", token: bob.token, body: { status: "paused" } }),
      idCtx(created[0].id),
    );
    expect(foreign.status).toBe(404);
    const del = await deleteRoute(request(`/api/watches/abc`, { method: "DELETE", token: alice.token }), idCtx("abc"));
    expect(del.status).toBe(404);
  });
});
