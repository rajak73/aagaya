import { afterEach, describe, expect, it, vi } from "vitest";
import { ajio, extractProductDetails, parseAjioUrl, toSnapshot } from "../src/adapters/ajio";
import { StoreFetchError } from "../src/types";
import { fixture } from "./helpers";

const parsed = (code: string) => parseAjioUrl(new URL(`https://www.ajio.com/p/${code}`))!;
const at = new Date("2026-10-30T18:08:00Z");

describe("AJIO product page (__PRELOADED_STATE__)", () => {
  it("reads an in-stock listing with per-size stock levels", () => {
    const snap = toSnapshot(extractProductDetails(fixture("ajio/pdp-700189364_black.html")), parsed("700189364_black"), at);
    expect(snap).toMatchObject({
      externalId: "700189364_black",
      canonicalUrl: "https://www.ajio.com/p/700189364_black",
      title: "Lithen Injex Men's Slides",
      brand: "PUMA",
      colorLabel: "Black",
      currency: "INR",
      pricePaise: 1_299_00,
      mrpPaise: 2_499_00,
      fetchedAt: at,
    });
    expect(snap.imageUrl).toMatch(/^https:\/\/assets\.ajio\.com\/.+-473Wx593H-700189364-black-MODEL\.jpg$/);
    // Ordered by AJIO's own size priority, not page order (page order is 6, 7, 8, 9, 10, 11 by code 003, 001, 002...).
    expect(snap.variants.map((v) => [v.externalId, v.sizeLabel, v.inStock, v.stockQty])).toEqual([
      ["700189364003", "6", true, 465],
      ["700189364001", "7", true, 558],
      ["700189364002", "8", true, 531],
      ["700189364006", "9", false, 0],
      ["700189364005", "10", false, 0],
      ["700189364004", "11", false, 0],
    ]);
    // Sold-out sizes carry a stale undiscounted price upstream; they show the listing price instead.
    expect(snap.variants.map((v) => v.pricePaise)).toEqual(Array(6).fill(1_299_00));
    expect(snap.variants.every((v) => v.mrpPaise === 2_499_00)).toBe(true);
    expect(snap.variants[0]!.optionValues).toEqual({ Size: "6", Color: "Black" });
    expect(snap.variants.map((v) => v.sortOrder)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("reads a fully sold-out listing", () => {
    const snap = toSnapshot(extractProductDetails(fixture("ajio/pdp-460835607_black.html")), parsed("460835607_black"), at);
    expect(snap.title).toBe("BMW M Motorsport Graphic Leadcat Sliders");
    expect(snap.variants).toHaveLength(11);
    expect(snap.variants.some((v) => v.inStock)).toBe(false);
    expect(snap.variants.map((v) => v.sizeLabel)).toEqual(["3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13"]);
    expect(snap).toMatchObject({ pricePaise: 2_999_00, mrpPaise: 2_999_00 });
  });

  it("uses the requested code even if the page reports a different one (size-level links)", () => {
    const details = extractProductDetails(fixture("ajio/pdp-700189364_black.html"));
    expect(toSnapshot(details, parsed("700189364003"), at).externalId).toBe("700189364003");
  });

  it("fails with parse when the state is missing or has no product", () => {
    expect(() => extractProductDetails("<html><script>window.foo = {}</script></html>")).toThrow(StoreFetchError);
    expect(() => extractProductDetails('<script>window.__PRELOADED_STATE__ = {"product":{"productDetails":{}}};</script>')).toThrow(
      expect.objectContaining({ kind: "parse" }),
    );
  });

  it("maps an explicit 404 in the page state to not_found", () => {
    const html = '<script>window.__PRELOADED_STATE__ = {"httpError":{"status":404},"product":{}};</script>';
    expect(() => extractProductDetails(html)).toThrow(expect.objectContaining({ kind: "not_found" }));
  });

  it("treats lowStock as in stock and unknown statuses by level", () => {
    const details = extractProductDetails(fixture("ajio/pdp-700189364_black.html"));
    const options = (details.variantOptions as Record<string, unknown>[]).map((o, i) => ({
      ...o,
      stock: [{ stockLevelStatus: "lowStock", stockLevel: 2 }, { stockLevel: 3 }, { stockLevelStatus: "inStock" }][i] ?? o.stock,
    }));
    const snap = toSnapshot({ ...details, variantOptions: options }, parsed("700189364_black"), at);
    expect(snap.variants.slice(0, 3).map((v) => [v.inStock, v.stockQty])).toEqual([[true, 2], [true, 3], [true, null]]);
  });
});

describe("AJIO fetch", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports Akamai's Access Denied page as blocked", async () => {
    vi.stubGlobal("fetch", async () => new Response(fixture("ajio/access-denied.html"), { status: 403, headers: { "content-type": "text/html" } }));
    await expect(ajio.fetchProduct(parsed("700189364_black"))).rejects.toMatchObject({ kind: "blocked", httpStatus: 403, retryable: true });
  });

  it("requests the canonical product page", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(fixture("ajio/pdp-700189364_black.html"), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const snap = await ajio.fetchProduct(parsed("700189364_black"));
    expect(snap.variants).toHaveLength(6);
    expect(fetchMock.mock.calls[0]![0]).toBe("https://www.ajio.com/p/700189364_black");
  });
});
