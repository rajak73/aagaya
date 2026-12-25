import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { products, stores, waitlistEntries, watches } from "@aagaya/db";
import { resolveProductUrl, type ParsedProductUrl } from "@aagaya/stores";
import { GET as productRoute } from "@/app/api/products/[id]/route";
import { POST as resolveRoute } from "@/app/api/products/resolve/route";
import { POST as inviteRoute } from "@/app/api/admin/waitlist/[id]/invite/route";
import { POST as watchesRoute } from "@/app/api/watches/route";
import { listStoreDemand } from "@/server/store-demand";
import { db, idCtx, makeProduct, makeStore, makeUser, request, resetState, snapshot } from "./helpers";

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock("@aagaya/stores", async () => {
  const actual = await vi.importActual<typeof import("@aagaya/stores")>("@aagaya/stores");
  return {
    ...actual,
    KNOWN_STORES: [{ slug: "myntra", name: "Myntra", adapter: "myntra", domain: "myntra.com" }],
    // real parsing, spied, so a test can tell whether short links were expanded
    resolveProductUrl: vi.fn(actual.resolveProductUrl),
    fetchProduct: mocks.fetch,
  };
});

const MYNTRA = "Look! https://www.myntra.com/sports-shoes/nike/nike-men-air-max/12345678/buy";
const DEMO = "http://demo.test/demo-store/p/court-classic";
const ADMIN_PHONE = "+919999999999";

let ipSeq = 0;

async function resolve(url: string, token?: string) {
  const res = await resolveRoute(
    request("/api/products/resolve", { method: "POST", body: { url }, token, headers: { "x-forwarded-for": `10.2.0.${++ipSeq % 250}` } }),
    undefined,
  );
  return { status: res.status, json: (await res.json()) as { product?: { id: number; store: { slug: string } }; error?: { code: string; message: string } } };
}

beforeEach(async () => {
  await resetState();
  mocks.fetch.mockReset();
  mocks.fetch.mockImplementation(async (parsed: ParsedProductUrl) =>
    snapshot(parsed.externalId, { "UK 8": false, "UK 9": true }, { url: parsed.canonicalUrl }),
  );
  vi.mocked(resolveProductUrl).mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe("launch mode: waitlist (default)", () => {
  it("non-admins get WAITLIST_ONLY for real stores, decided from the text alone", async () => {
    const user = await makeUser("+919812345678");
    for (const token of [undefined, user.token]) {
      const myntra = await resolve(MYNTRA, token);
      expect(myntra.status).toBe(403);
      expect(myntra.json.error).toEqual({
        code: "WAITLIST_ONLY",
        message: "AaGaya is in private beta. Join the waitlist and we'll track this for you at launch",
      });
      // catalog store share links and pages, generic short links: no expansion, still WAITLIST_ONLY
      for (const text of ["https://myntr.it/AbC123", "https://www.myntra.com/men-sneakers", "https://bit.ly/3xyz"]) {
        const r = await resolve(text, token);
        expect(r.status, text).toBe(403);
        expect(r.json.error!.code, text).toBe("WAITLIST_ONLY");
      }
    }
    expect(resolveProductUrl).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(await db().select().from(stores)).toHaveLength(0);
  });

  it("unsupported stores are WAITLIST_ONLY too (with their own message) and still count as demand", async () => {
    const r = await resolve("https://www.vegnonveg.com/products/air-jordan-1-low");
    expect(r.status).toBe(403);
    expect(r.json.error!.code).toBe("WAITLIST_ONLY");
    expect(r.json.error!.message).toMatch(/don't support that store yet/);
    const amazon = await resolve("amazon.in/dp/B0123");
    expect(amazon.json.error!.code).toBe("WAITLIST_ONLY");
    expect((await listStoreDemand()).map((d) => d.domain).sort()).toEqual(["amazon.in", "vegnonveg.com"]);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("text without a link and demo pages that aren't products keep their INVALID_URL errors", async () => {
    const none = await resolve("these shoes are lit");
    expect(none.status).toBe(400);
    expect(none.json.error!.code).toBe("INVALID_URL");
    const demoHome = await resolve("http://demo.test/demo-store");
    expect(demoHome.status).toBe(400);
    expect(demoHome.json.error).toEqual({
      code: "INVALID_URL",
      message: "That's an AaGaya Demo Store page, not a product — open the product and copy its link",
    });
  });

  it("the demo store works for everyone", async () => {
    const r = await resolve(DEMO);
    expect(r.status).toBe(200);
    expect(r.json.product!.store.slug).toBe("demo");
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.fetch.mock.calls[0]![0]).toMatchObject({ adapter: "demo", externalId: "court-classic" });
  });

  it("admins resolve real stores exactly as before", async () => {
    const admin = await makeUser(ADMIN_PHONE);
    const r = await resolve(MYNTRA, admin.token);
    expect(r.status).toBe(200);
    expect(r.json.product!.store.slug).toBe("myntra");
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const unsupported = await resolve("https://www.vegnonveg.com/products/x", admin.token);
    expect(unsupported.status).toBe(422);
    expect(unsupported.json.error!.code).toBe("UNSUPPORTED_STORE");
    expect((await resolve("no link", admin.token)).json.error!.code).toBe("INVALID_URL");
    expect((await resolve("https://www.myntra.com/men-sneakers", admin.token)).json.error!.code).toBe("INVALID_URL");
  });
});

describe("launch mode: open", () => {
  it("nothing is gated", async () => {
    vi.stubEnv("LAUNCH_MODE", "open");
    const r = await resolve(MYNTRA);
    expect(r.status).toBe(200);
    expect(r.json.product!.store.slug).toBe("myntra");
    expect((await resolve("https://www.vegnonveg.com/products/x")).json.error!.code).toBe("UNSUPPORTED_STORE");
  });
});

describe("watching in waitlist mode", () => {
  async function setup() {
    const myntra = await makeStore({ slug: "myntra", name: "Myntra", adapter: "myntra", domain: "myntra.com" });
    const demo = await makeStore({ slug: "demo", name: "AaGaya Demo Store", adapter: "demo", domain: "demo.test" });
    const real = await makeProduct(myntra, snapshot("12345678", { "UK 8": false, "UK 9": true }));
    const fake = await makeProduct(demo, snapshot("court-classic", { "UK 8": false, "UK 9": true }));
    return { real, fake };
  }

  const watch = async (token: string | undefined, productId: number, variantId: number) => {
    const res = await watchesRoute(request("/api/watches", { method: "POST", token, body: { productId, variantIds: [variantId] } }), undefined);
    return { status: res.status, json: (await res.json()) as { watches?: unknown[]; error?: { code: string } } };
  };

  it("non-admins can watch demo listings only; admins and open mode can watch anything", async () => {
    const { real, fake } = await setup();
    const user = await makeUser("+919812345678");
    const admin = await makeUser(ADMIN_PHONE);

    expect((await watch(undefined, real.product.id, real.variants["UK 8"]!.id)).status).toBe(401);

    const refused = await watch(user.token, real.product.id, real.variants["UK 8"]!.id);
    expect(refused.status).toBe(403);
    expect(refused.json.error!.code).toBe("WAITLIST_ONLY");
    expect(await db().select().from(watches)).toHaveLength(0);

    const demoWatch = await watch(user.token, fake.product.id, fake.variants["UK 8"]!.id);
    expect(demoWatch.status).toBe(200);
    expect(demoWatch.json.watches).toHaveLength(1);

    expect((await watch(admin.token, real.product.id, real.variants["UK 8"]!.id)).status).toBe(200);
    expect((await watch(user.token, 99_999, 1)).json.error!.code).toBe("NOT_FOUND");

    vi.stubEnv("LAUNCH_MODE", "open");
    expect((await watch(user.token, real.product.id, real.variants["UK 8"]!.id)).status).toBe(200);
    expect(await db().select().from(watches)).toHaveLength(3);
  });

  it("an invite off the waitlist opens real stores to that number", async () => {
    const { real } = await setup();
    const user = await makeUser("+919812345678");
    const admin = await makeUser(ADMIN_PHONE);
    const [entry] = await db().insert(waitlistEntries).values({ phone: user.phone!, referralCode: "INVITE01" }).returning();
    expect((await resolve(MYNTRA, user.token)).json.error!.code).toBe("WAITLIST_ONLY");

    const invited = await inviteRoute(request(`/api/admin/waitlist/${entry!.id}/invite`, { method: "POST", token: admin.token }), idCtx(entry!.id));
    expect(invited.status).toBe(200);
    expect((await resolve(MYNTRA, user.token)).status).toBe(200);
    expect((await watch(user.token, real.product.id, real.variants["UK 8"]!.id)).status).toBe(200);

    // Leaving the waitlist ends early access.
    await db().delete(waitlistEntries);
    expect((await resolve(MYNTRA, user.token)).json.error!.code).toBe("WAITLIST_ONLY");
  });

  it("product pages stay public whatever the store", async () => {
    const { real } = await setup();
    const res = await productRoute(request(`/api/products/${real.product.id}`), idCtx(real.product.id));
    expect(res.status).toBe(200);
    expect(await db().select().from(products)).toHaveLength(2);
  });
});
