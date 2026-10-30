import { afterEach, describe, expect, it } from "vitest";
import { extractPdpData, fetchStyle, myntraSession, parseMyntraUrl, toSnapshot } from "../src/adapters/myntra";
import { StoreFetchError } from "../src/types";
import { fixture, jsonFixture, sendJson, startServer, type TestServer } from "./helpers";

const parsed = (id: string) => parseMyntraUrl(new URL(`https://www.myntra.com/${id}`))!;
const at = new Date("2026-10-30T17:46:14Z");

describe("Myntra product page (window.__myx)", () => {
  const snap = toSnapshot(extractPdpData(fixture("myntra/pdp-41856819.html"), "41856819"), parsed("41856819"), at);

  it("reads listing fields", () => {
    expect(snap).toMatchObject({
      externalId: "41856819",
      canonicalUrl: "https://www.myntra.com/41856819",
      title: "Puma Skyrocket Lite 2 Running Shoes",
      brand: "Puma",
      colorLabel: "Grey",
      currency: "INR",
      pricePaise: 2_999_00,
      mrpPaise: 4_999_00,
      fetchedAt: at,
    });
    expect(snap.imageUrl).toBe(
      "https://assets.myntassets.com/h_720,q_90,w_540/v1/assets/images/2026/AUGUST/29/bfd5cfff414745d79d998ef602b7f963.jpg",
    );
  });

  it("maps every size to a SKU variant with UK labels, stock and price", () => {
    expect(snap.variants.map((v) => v.sizeLabel)).toEqual([
      "UK 3", "UK 4", "UK 5", "UK 6", "UK 7", "UK 8", "UK 9", "UK 9.5", "UK 10", "UK 11", "UK 12",
    ]);
    expect(snap.variants.filter((v) => v.inStock).map((v) => v.sizeLabel)).toEqual(["UK 6", "UK 7", "UK 8", "UK 9", "UK 10", "UK 11"]);
    expect(snap.variants.map((v) => v.sortOrder)).toEqual([...Array(11).keys()]);
    expect(snap.variants[3]).toEqual({
      externalId: "133795772",
      sizeLabel: "UK 6",
      colorLabel: null,
      optionValues: { Size: "UK 6", UK: "6", US: "7", EURO: "39" },
      inStock: true,
      stockQty: 298,
      pricePaise: 2_999_00,
      mrpPaise: 4_999_00,
      sortOrder: 3,
    });
    // Sold out: no seller offer, so it shows the listing price and zero stock.
    expect(snap.variants[0]).toMatchObject({ externalId: "133795774", inStock: false, stockQty: 0, pricePaise: 2_999_00, mrpPaise: 4_999_00 });
    expect(new Set(snap.variants.map((v) => v.externalId)).size).toBe(11);
  });

  it("treats `pdpData: null` (unknown style) as not_found", () => {
    const err = catchError(() => extractPdpData(fixture("myntra/pdp-not-found.html"), "99999991"));
    expect(err).toMatchObject({ kind: "not_found", retryable: false });
  });

  it("fails with parse when the page carries no data", () => {
    expect(catchError(() => extractPdpData("<html><body>maintenance</body></html>", "1"))).toMatchObject({ kind: "parse" });
  });

  it("refuses data for a different style than requested", () => {
    const style = extractPdpData(fixture("myntra/pdp-41856819.html"), "41856819");
    expect(catchError(() => toSnapshot(style, parsed("41856816"), at))).toMatchObject({ kind: "not_found" });
  });

  it("fails with parse when a style has no sizes", () => {
    const style = { ...extractPdpData(fixture("myntra/pdp-41856819.html"), "41856819"), sizes: [] };
    expect(catchError(() => toSnapshot(style, parsed("41856819"), at))).toMatchObject({ kind: "parse" });
  });
});

describe("Myntra JSON gateway", () => {
  // Apparel with several sellers per size, captured from /gateway/v2/product/18389666.
  const style = jsonFixture("myntra/gateway-18389666.json").style as Record<string, unknown>;
  const snap = toSnapshot(style, parsed("18389666"), at);

  it("labels apparel sizes without a scale prefix", () => {
    expect(snap.variants.map((v) => [v.sizeLabel, v.inStock])).toEqual([
      ["S", true], ["M", true], ["L", true], ["XL", false], ["XXL", false],
    ]);
    expect(snap).toMatchObject({ title: "Jack & Jones Men Navy Blue Solid Cotton Lounge T-shirt", brand: "Jack & Jones", colorLabel: "Navy Blue" });
  });

  it("prices each size by the buy-button seller that has stock, and sums stock across sellers", () => {
    const [s, m, l] = snap.variants;
    // S: preferred seller 74212 has no S in stock, next preference 4076 does (₹489).
    expect(s).toMatchObject({ pricePaise: 489_00, mrpPaise: 699_00, stockQty: 1 });
    // M: sellers 74212 (12 @ ₹311), 10542 (2 @ ₹314), 4076 (1 @ ₹489).
    expect(m).toMatchObject({ pricePaise: 311_00, stockQty: 15 });
    expect(l).toMatchObject({ pricePaise: 311_00, stockQty: 1 });
  });

  it("derives the listing price from live offers (the gateway has no `price`)", () => {
    expect(snap.pricePaise).toBe(311_00);
    expect(snap.mrpPaise).toBe(699_00);
    expect(snap.variants.filter((v) => !v.inStock).map((v) => v.pricePaise)).toEqual([311_00, 311_00]);
  });
});

describe("Myntra fetch flow (page warm-up, then gateway)", () => {
  let server: TestServer | undefined;
  afterEach(async () => {
    myntraSession.clear();
    await server?.close();
    server = undefined;
  });

  const page = fixture("myntra/pdp-41856819.html");
  const gateway = { style: extractPdpData(page, "41856819") };

  it("warms up via the product page, then uses the gateway with the session cookie", async () => {
    server = await startServer((req, res) => {
      if (req.url === "/41856819") {
        res.writeHead(200, { "content-type": "text/html", "set-cookie": "at=TOKEN123; Domain=.myntra.com; Path=/; HttpOnly" });
        res.end(page);
      } else if (req.url === "/gateway/v2/product/41856819" && req.headers.cookie === "at=TOKEN123") {
        sendJson(res, 200, gateway);
      } else sendJson(res, 401, {});
    });

    await fetchStyle("41856819", {}, server.url);
    expect(myntraSession.token).toBe("TOKEN123");
    const second = await fetchStyle("41856819", {}, server.url);
    expect(second.style.id).toBe(41856819);
    expect(server.requests.map((r) => r.url)).toEqual(["/41856819", "/gateway/v2/product/41856819"]);
    expect(server.requests[1]!.headers.accept).toContain("application/json");
  });

  it("falls back to the page when the gateway rejects the session", async () => {
    myntraSession.token = "EXPIRED";
    server = await startServer((req, res) => {
      if (req.url?.startsWith("/gateway/")) sendJson(res, 401, {});
      else {
        res.writeHead(200, { "content-type": "text/html", "set-cookie": "at=FRESH; Path=/" });
        res.end(page);
      }
    });
    const result = await fetchStyle("41856819", {}, server.url);
    expect(result.style.name).toBe("Puma Skyrocket Lite 2 Running Shoes");
    expect(myntraSession.token).toBe("FRESH");
  });

  it("falls back to the page when the gateway is bot-blocked", async () => {
    myntraSession.token = "TOKEN";
    server = await startServer((req, res) => {
      if (req.url?.startsWith("/gateway/")) {
        res.writeHead(403, { "content-type": "text/html" });
        res.end(fixture("ajio/access-denied.html"));
      } else res.end(page);
    });
    await expect(fetchStyle("41856819", {}, server.url)).resolves.toBeDefined();
    expect(myntraSession.token).toBeNull();
  });

  it("reports a gateway 404 as not_found without retrying via the page", async () => {
    myntraSession.token = "TOKEN";
    server = await startServer((_req, res) => sendJson(res, 404, jsonFixture("myntra/gateway-not-found.json")));
    await expect(fetchStyle("99999991", {}, server.url)).rejects.toMatchObject({ kind: "not_found" });
    expect(server.requests).toHaveLength(1);
  });

  it("passes rate limiting through", async () => {
    server = await startServer((_req, res) => sendJson(res, 429, {}));
    await expect(fetchStyle("41856819", {}, server.url)).rejects.toMatchObject({ kind: "rate_limited", httpStatus: 429 });
  });
});

function catchError(fn: () => unknown): StoreFetchError | undefined {
  try {
    fn();
  } catch (err) {
    if (err instanceof StoreFetchError) return err;
    throw err;
  }
  return undefined;
}
