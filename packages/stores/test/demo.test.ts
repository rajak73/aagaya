import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchProduct, parseProductUrl } from "../src/index";
import type { ParsedProductUrl } from "../src/types";
import { sendJson, startServer, type TestServer } from "./helpers";

// Shaped like DemoProductDTO in apps/web/src/lib/contracts.ts.
const sunsetRunner = {
  id: "sunset-runner-2",
  title: "Sunset Runner 2",
  brand: "Bandra Kicks",
  imageUrl: "/demo/sunset-runner-2.svg",
  colorLabel: "Coral / Cream",
  pricePaise: 6_499_00,
  mrpPaise: 7_999_00,
  sizes: [
    { label: "UK 6", inStock: true, qty: 3 },
    { label: "UK 7", inStock: false, qty: 0 },
    { label: "UK 8", inStock: true, qty: 1 },
  ],
  url: "http://localhost:3000/demo-store/p/sunset-runner-2",
  updatedAt: "2026-10-30T12:00:00.000Z",
};

describe("demo adapter against a local demo-store API", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer((req, res) => {
      const id = req.url?.match(/^\/api\/demo-store\/products\/([^/?]+)$/)?.[1];
      if (id === "sunset-runner-2") sendJson(res, 200, sunsetRunner);
      else if (id === "broken") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{not json");
      } else if (id === "no-sizes") sendJson(res, 200, { ...sunsetRunner, sizes: [] });
      else if (id === "crash") sendJson(res, 500, { error: { code: "INTERNAL", message: "boom" } });
      else if (id === "moved") {
        // Plain-http redirect on the demo host: allowed for our own demo server only.
        res.writeHead(302, { location: "/api/demo-store/products/sunset-runner-2" });
        res.end();
      } else if (id === "offsite") {
        res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
        res.end();
      }
      else sendJson(res, 404, { error: { code: "NOT_FOUND", message: "no such product" } });
    });
  });
  afterAll(() => server.close());

  const ctx = () => ({ demoStoreBaseUrl: server.url });
  const parse = (id: string) => parseProductUrl(`${server.url}/demo-store/p/${id}`, ctx())!;

  it("turns every size into a variant keyed by its label", async () => {
    const parsed = parse("sunset-runner-2");
    expect(parsed).toEqual({
      adapter: "demo",
      storeSlug: "demo",
      domain: new URL(server.url).host,
      externalId: "sunset-runner-2",
      canonicalUrl: `${server.url}/demo-store/p/sunset-runner-2`,
    });

    const snap = await fetchProduct(parsed, ctx());
    expect(snap).toMatchObject({
      externalId: "sunset-runner-2",
      canonicalUrl: `${server.url}/demo-store/p/sunset-runner-2`,
      title: "Sunset Runner 2",
      brand: "Bandra Kicks",
      colorLabel: "Coral / Cream",
      imageUrl: `${server.url}/demo/sunset-runner-2.svg`,
      currency: "INR",
      pricePaise: 6_499_00,
      mrpPaise: 7_999_00,
    });
    expect(snap.variants).toEqual([
      { externalId: "UK 6", sizeLabel: "UK 6", colorLabel: null, optionValues: { Size: "UK 6" }, inStock: true, stockQty: 3, pricePaise: 6_499_00, mrpPaise: 7_999_00, sortOrder: 0 },
      expect.objectContaining({ externalId: "UK 7", inStock: false, stockQty: 0, sortOrder: 1 }),
      expect.objectContaining({ externalId: "UK 8", inStock: true, stockQty: 1, sortOrder: 2 }),
    ]);
    expect(snap.fetchedAt).toBeInstanceOf(Date);
    expect(server.requests.at(-1)?.url).toBe("/api/demo-store/products/sunset-runner-2");
  });

  it("works from the fields the worker stores in the DB", async () => {
    const fromDb: ParsedProductUrl = {
      adapter: "demo",
      storeSlug: "demo",
      domain: new URL(server.url).host,
      externalId: "sunset-runner-2",
      canonicalUrl: `${server.url}/demo-store/p/sunset-runner-2`,
    };
    await expect(fetchProduct(fromDb, ctx())).resolves.toMatchObject({ title: "Sunset Runner 2" });
    // Without DEMO_STORE_BASE_URL in the context it falls back to the stored canonical URL.
    await expect(fetchProduct(fromDb)).resolves.toMatchObject({ title: "Sunset Runner 2" });
  });

  it("follows plain-http redirects on the demo host (exempt from https-only) but not off it", async () => {
    await expect(fetchProduct(parse("moved"), ctx())).resolves.toMatchObject({ externalId: "moved", title: "Sunset Runner 2" });
    await expect(fetchProduct(parse("offsite"), ctx())).rejects.toMatchObject({ kind: "blocked", message: expect.stringContaining("refused redirect off") });
  });

  it("never sends demo requests through the store proxy", async () => {
    const snap = await fetchProduct(parse("sunset-runner-2"), { ...ctx(), proxyUrl: "http://127.0.0.1:9" });
    expect(snap.variants).toHaveLength(3);
  });

  it("maps API failures to fetch error kinds", async () => {
    await expect(fetchProduct(parse("does-not-exist"), ctx())).rejects.toMatchObject({ kind: "not_found", retryable: false });
    await expect(fetchProduct(parse("crash"), ctx())).rejects.toMatchObject({ kind: "network", httpStatus: 500 });
    await expect(fetchProduct(parse("broken"), ctx())).rejects.toMatchObject({ kind: "parse" });
    await expect(fetchProduct(parse("no-sizes"), ctx())).rejects.toMatchObject({ kind: "parse" });
  });

  it("maps an unreachable demo store to network", async () => {
    const dead = await startServer((_req, res) => res.end());
    const base = dead.url;
    await dead.close();
    const parsed = parseProductUrl(`${base}/demo-store/p/sunset-runner-2`, { demoStoreBaseUrl: base })!;
    await expect(fetchProduct(parsed, { demoStoreBaseUrl: base })).rejects.toMatchObject({ kind: "network" });
  });
});
