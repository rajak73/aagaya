import { lookup } from "node:dns/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchShopifyProduct, parseShopifyUrl, pickSizeOption, toSnapshot, withScale } from "../src/adapters/shopify";
import type { ParsedProductUrl } from "../src/types";
import { jsonFixture } from "./helpers";

// Unknown shops are DNS-checked before we fetch them; keep that offline and controllable.
vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
const lookupMock = vi.mocked(lookup) as unknown as ReturnType<typeof vi.fn>;

const at = new Date("2026-10-30T17:53:00Z");
const parsed = (url: string) => parseShopifyUrl(new URL(url))!;
const snapshotOf = (file: string, url: string) => toSnapshot(jsonFixture(`shopify/${file}.json`), parsed(url), at);

describe("Shopify /products/<handle>.js", () => {
  it("Superkicks: single 'Shoe Size (UK)' option, sold out, no compare-at price", () => {
    const snap = snapshotOf("superkicks.in", "https://www.superkicks.in/products/adidas-pw-adistar-jellyfish-white-white-white");
    expect(snap).toMatchObject({
      externalId: "adidas-pw-adistar-jellyfish-white-white-white",
      canonicalUrl: "https://www.superkicks.in/products/adidas-pw-adistar-jellyfish-white-white-white",
      title: "ADIDAS | PW ADISTAR JELLYFISH { WHITE/WHITE/WHITE",
      brand: "adidas Originals",
      colorLabel: null,
      pricePaise: 29_999_00,
      mrpPaise: 29_999_00,
      imageUrl: expect.stringMatching(/^https:\/\/cdn\.shopify\.com\//),
    });
    expect(snap.variants).toEqual([
      { externalId: "68415673368827", sizeLabel: "UK 7.5", colorLabel: null, optionValues: { "Shoe Size (UK)": "7.5" }, inStock: false, stockQty: null, pricePaise: 29_999_00, mrpPaise: 29_999_00, sortOrder: 0 },
      expect.objectContaining({ externalId: "49130672881915", sizeLabel: "UK 8", sortOrder: 1 }),
      expect.objectContaining({ externalId: "49216863240443", sizeLabel: "UK 8.5", sortOrder: 2 }),
    ]);
  });

  it("Snitch: Color + Size with a single colour sets the listing colour", () => {
    const snap = snapshotOf("snitch.co.in", "https://www.snitch.co.in/products/self-design-slim-fit-shirt-4lsfs0005-02");
    expect(snap.colorLabel).toBe("Off White");
    expect(snap.variants.map((v) => v.sizeLabel)).toEqual(["XS", "S", "M", "L", "XL", "XXL"]);
    expect(snap.variants[0]).toMatchObject({ colorLabel: "Off White", optionValues: { Color: "Off White", Size: "XS" }, pricePaise: 1_599_00, mrpPaise: 1_599_00 });
  });

  it("Nobero: 17 colours x 6 sizes, colour-major order, sizes smallest first", () => {
    const snap = snapshotOf("nobero.com", "https://nobero.com/products/classic-hoodie-copy");
    expect(snap.variants).toHaveLength(102);
    expect(snap.colorLabel).toBeNull();
    expect(snap.variants.slice(0, 7).map((v) => `${v.colorLabel}/${v.sizeLabel}`)).toEqual([
      "Almond Buff/S", "Almond Buff/M", "Almond Buff/L", "Almond Buff/XL", "Almond Buff/XXL", "Almond Buff/XXXL", "Navy Blue/S",
    ]);
    expect(snap.variants.map((v) => v.sortOrder)).toEqual([...Array(102).keys()]);
    expect(snap.variants.filter((v) => v.inStock)).toHaveLength(88);
    expect(snap).toMatchObject({ pricePaise: 1_399_00, mrpPaise: 1_799_00 });
    expect(new Set(snap.variants.map((v) => v.externalId)).size).toBe(102);
  });

  it("Bonkers Corner: compare_at_price becomes the MRP", () => {
    const snap = snapshotOf("bonkerscorner.com", "https://www.bonkerscorner.com/products/black-texture-faux-leather-jacket");
    expect(snap).toMatchObject({ pricePaise: 3_299_00, mrpPaise: 3_999_00 });
    expect(snap.variants.every((v) => v.mrpPaise === 3_999_00 && v.inStock)).toBe(true);
  });

  it("Comet: numeric shoe sizes without a declared scale stay as shown", () => {
    const snap = snapshotOf("wearcomet.com", "https://www.wearcomet.com/products/apex-red-velvet");
    expect(snap.variants.map((v) => [v.sizeLabel, v.inStock])).toEqual([
      ["4", false], ["5", true], ["6", true], ["7", true], ["8", true], ["9", true], ["10", true], ["11", true], ["12", false],
    ]);
  });

  it("Urban Monkey: a 'Size type' option counts as the size", () => {
    const snap = snapshotOf("urbanmonkey.com", "https://www.urbanmonkey.com/products/black-trucker-baseball-monkey-cap");
    expect(snap.variants.map((v) => [v.sizeLabel, v.inStock])).toEqual([["M/L", true], ["S/M", false]]);
  });

  it("Limited Edt and Crep Dog Crew: plain Size option", () => {
    expect(snapshotOf("limitededt.in", "https://limitededt.in/products/complete-clean-kit").variants.map((v) => v.sizeLabel)).toEqual(["OS"]);
    const cdc = snapshotOf("crepdogcrew.com", "https://crepdogcrew.com/products/ultra-basics-sweatshirt-grey");
    expect(cdc.variants.map((v) => v.sizeLabel)).toEqual(["XXXS", "XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"]);
    expect(cdc.brand).toBe("DEADBEAR");
  });
});

describe("Shopify option handling", () => {
  const product = (options: unknown[], variants: Record<string, unknown>[]) => ({ title: "Thing", vendor: "Brand", options, variants });
  const p = parsed("https://shop.example.in/products/thing");

  it("a product without options is a single 'One Size' variant", () => {
    const snap = toSnapshot(
      product([{ name: "Title", position: 1, values: ["Default Title"] }], [{ id: 1, title: "Default Title", options: ["Default Title"], available: true, price: 99900, compare_at_price: null }]),
      p,
      at,
    );
    expect(snap.variants).toEqual([expect.objectContaining({ externalId: "1", sizeLabel: "One Size", optionValues: {}, inStock: true, pricePaise: 999_00 })]);
  });

  it("colour-only listings get 'One Size' per colour", () => {
    const snap = toSnapshot(
      product(["Colour"], [
        { id: 1, option1: "Black", available: false, price: 50000 },
        { id: 2, option1: "Red", available: true, price: 50000 },
      ]),
      p,
      at,
    );
    expect(snap.variants.map((v) => [v.sizeLabel, v.colorLabel, v.inStock])).toEqual([["One Size", "Black", false], ["One Size", "Red", true]]);
  });

  it("finds an unnamed size option by its values and keeps other options in the label", () => {
    const options = [
      { name: "Fit", values: ["Regular", "Oversized"] },
      { name: "Option", values: ["S", "M", "L"] },
    ];
    expect(pickSizeOption(options)).toBe(1);
    expect(pickSizeOption([{ name: "Material", values: ["Cotton", "Linen"] }])).toBe(-1);
    expect(pickSizeOption([{ name: "Colour", values: ["S", "M"] }])).toBe(-1);
    expect(pickSizeOption([{ name: "Waist", values: ["28", "30", "32", "34"] }])).toBe(0);
    expect(pickSizeOption([{ name: "US Size", values: ["US 8", "US 9"] }, { name: "Size", values: [] }])).toBe(0);
  });

  it("prefixes bare numeric sizes with the scale named by the option", () => {
    expect(withScale("Shoe Size (UK)", "8")).toBe("UK 8");
    expect(withScale("US Size", "9.5")).toBe("US 9.5");
    expect(withScale("EU size", "42")).toBe("EU 42");
    expect(withScale("Size", "8")).toBe("8");
    expect(withScale("UK Size", "UK 8")).toBe("UK 8");
    expect(withScale("Size (UK)", "M")).toBe("M");
  });

  it("tolerates decimal-string prices and drops a compare-at price below the price", () => {
    const snap = toSnapshot(product(["Size"], [{ id: 7, option1: "M", available: true, price: "1599.00", compare_at_price: 100 }]), p, at);
    expect(snap.variants[0]).toMatchObject({ pricePaise: 1_599_00, mrpPaise: 1_599_00 });
  });

  it("fails with parse for a product without variants", () => {
    expect(() => toSnapshot(product(["Size"], []), p, at)).toThrow(expect.objectContaining({ kind: "parse" }));
  });
});

describe("Shopify fetch", () => {
  afterEach(() => vi.unstubAllGlobals());
  // Exactly the fields the worker stores: adapter, store slug, domain, external id, canonical URL.
  const fromDb: ParsedProductUrl = {
    adapter: "shopify",
    storeSlug: "superkicks-in",
    domain: "superkicks.in",
    externalId: "adidas-pw-adistar-jellyfish-white-white-white",
    canonicalUrl: "https://www.superkicks.in/products/adidas-pw-adistar-jellyfish-white-white-white",
  };
  const body = JSON.stringify(jsonFixture("shopify/superkicks.in.json"));

  it("fetches <canonical>.js from the fields stored in the DB", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body, { status: 200, headers: { "content-type": "application/javascript" } }));
    vi.stubGlobal("fetch", fetchMock);
    const snap = await fetchShopifyProduct(fromDb);
    expect(fetchMock.mock.calls[0]![0]).toBe("https://www.superkicks.in/products/adidas-pw-adistar-jellyfish-white-white-white.js");
    expect(snap.externalId).toBe(fromDb.externalId);
    expect(snap.variants).toHaveLength(3);
  });

  it("explains when the site isn't Shopify", async () => {
    vi.stubGlobal("fetch", async () => new Response("<!DOCTYPE html><html><head><title>Shop</title></head></html>", { status: 200 }));
    await expect(fetchShopifyProduct(fromDb)).rejects.toMatchObject({ kind: "unsupported", message: expect.stringContaining("not a Shopify store") });
  });

  it("reports a password-protected (drop-locked) shop as blocked", async () => {
    vi.stubGlobal("fetch", async () => {
      const res = new Response("<html><title>Opening soon</title></html>", { status: 200 });
      Object.defineProperty(res, "url", { value: "https://www.superkicks.in/password" });
      return res;
    });
    await expect(fetchShopifyProduct(fromDb)).rejects.toMatchObject({ kind: "blocked" });
  });

  it("maps a missing handle to not_found and Shopify's throttle to rate_limited", async () => {
    vi.stubGlobal("fetch", async () => new Response("Not Found", { status: 404 }));
    await expect(fetchShopifyProduct(fromDb)).rejects.toMatchObject({ kind: "not_found", retryable: false });
    vi.stubGlobal("fetch", async () => new Response('{"errors":[{"message":"You have sent too many requests."}]}', { status: 429 }));
    await expect(fetchShopifyProduct(fromDb)).rejects.toMatchObject({ kind: "rate_limited" });
  });

  describe("unknown shops", () => {
    const unknown = (host: string): ParsedProductUrl => ({
      adapter: "shopify",
      storeSlug: host.replace(/\./g, "-"),
      domain: host,
      externalId: "boxy-tee",
      canonicalUrl: `https://${host}/products/boxy-tee`,
    });
    const productJs = JSON.stringify(jsonFixture("shopify/snitch.co.in.json"));

    it("refuses domains that resolve to private addresses, before any request", async () => {
      lookupMock.mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      await expect(fetchShopifyProduct(unknown("localtest.me"))).rejects.toMatchObject({ kind: "not_found" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("reports a domain that doesn't exist as not_found", async () => {
      lookupMock.mockRejectedValue(Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" }));
      await expect(fetchShopifyProduct(unknown("no-such-shop.in"))).rejects.toMatchObject({ kind: "not_found" });
    });

    it("accepts INR shops and checks the currency once per host", async () => {
      lookupMock.mockResolvedValue([{ address: "23.227.38.65", family: 4 }]);
      const fetchMock = vi.fn(async (url: string) =>
        url.endsWith("/meta.json") ? new Response('{"currency":"INR"}') : new Response(productJs),
      );
      vi.stubGlobal("fetch", fetchMock);
      await fetchShopifyProduct(unknown("inr-shop.in"));
      await fetchShopifyProduct(unknown("inr-shop.in"));
      expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
        "https://inr-shop.in/products/boxy-tee.js",
        "https://inr-shop.in/meta.json",
        "https://inr-shop.in/products/boxy-tee.js",
      ]);
    });

    it("rejects shops that price in another currency (prices would not be paise)", async () => {
      lookupMock.mockResolvedValue([{ address: "23.227.38.65", family: 4 }]);
      vi.stubGlobal("fetch", async (url: string) =>
        url.endsWith("/meta.json") ? new Response('{"currency":"USD"}') : new Response(productJs),
      );
      await expect(fetchShopifyProduct(unknown("us-shop.com"))).rejects.toMatchObject({ kind: "unsupported", message: expect.stringContaining("USD") });
    });
  });
});
