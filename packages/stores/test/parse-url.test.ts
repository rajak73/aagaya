import { describe, expect, it } from "vitest";
import { parseProductUrl } from "../src/index";
import type { FetchContext, ParsedProductUrl } from "../src/types";

type Expected = Pick<ParsedProductUrl, "adapter" | "externalId"> & Partial<ParsedProductUrl>;

const MYNTRA_STYLE = { adapter: "myntra", storeSlug: "myntra", domain: "myntra.com", externalId: "24183542", canonicalUrl: "https://www.myntra.com/24183542" } as const;

describe("parseProductUrl: Myntra", () => {
  const cases: [string, Expected][] = [
    ["https://www.myntra.com/sports-shoes/puma/puma-men-xyz/24183542/buy", MYNTRA_STYLE],
    ["https://www.myntra.com/sports-shoes/puma/puma-men-xyz/24183542", MYNTRA_STYLE],
    ["https://www.myntra.com/sports-shoes/puma/puma-men-xyz/24183542/buy/", MYNTRA_STYLE],
    ["https://www.myntra.com/24183542", MYNTRA_STYLE],
    ["https://myntra.com/24183542", MYNTRA_STYLE],
    ["https://m.myntra.com/sports-shoes/puma/puma-men-xyz/24183542/buy", MYNTRA_STYLE],
    ["HTTPS://WWW.MYNTRA.COM/Sports-Shoes/Puma/Puma-Men-Xyz/24183542/BUY", MYNTRA_STYLE],
    ["www.myntra.com/sports-shoes/puma/puma-men-xyz/24183542/buy", MYNTRA_STYLE],
    ["myntra.com/24183542", MYNTRA_STYLE],
    [
      "https://www.myntra.com/sports-shoes/puma/puma-men-xyz/24183542/buy?utm_source=social_share_pdp&utm_medium=deeplink&utm_campaign=social_share_pdp_deeplink",
      MYNTRA_STYLE,
    ],
    ["https://www.myntra.com/sports-shoes/puma/puma-men-xyz/24183542/buy#reviews", MYNTRA_STYLE],
    ["https://www.myntra.com/tshirts/jack+%26+jones/jack--jones-men-tee/24183542/buy", MYNTRA_STYLE],
    [
      "Hey! Check out this product on Myntra: Puma Men Running Shoes https://www.myntra.com/sports-shoes/puma/puma-men-xyz/24183542/buy",
      MYNTRA_STYLE,
    ],
    ["Look 👉 (https://www.myntra.com/24183542/buy).", MYNTRA_STYLE],
    ["Shoes!!https://www.myntra.com/24183542, grab them", MYNTRA_STYLE],
    // Affiliate / redirect wrappers that carry the store URL in a query parameter.
    [
      "https://trackingv3.linkredirect.in/visitretailer/2468?id=85410&shareid=s2plMqP&dl=https%3A%2F%2Fwww.myntra.com%2Fsports-shoes%2Fpuma%2Fx%2F24183542%2Fbuy&source=Default",
      MYNTRA_STYLE,
    ],
    ["https://www.google.com/url?q=https://www.myntra.com/24183542/buy&sa=D&source=editors", MYNTRA_STYLE],
  ];
  it.each(cases)("%s", (input, expected) => {
    expect(parseProductUrl(input)).toMatchObject(expected);
  });

  it.each([
    "https://www.myntra.com/",
    "https://www.myntra.com/sports-shoes",
    "https://www.myntra.com/shop/obs-puma",
    "https://www.myntra.com/men-tshirts?p=2",
    "https://www.myntra.com/buy",
    "https://www.myntra.com/123", // too short to be a style id
    "https://www.myntra.com/sports-shoes/puma/x/024183542/buy",
    "https://myntra.com.evil.example/24183542",
    "https://notmyntra.com/24183542/buy",
  ])("rejects %s", (input) => {
    expect(parseProductUrl(input)?.adapter).not.toBe("myntra");
  });
});

describe("parseProductUrl: AJIO", () => {
  const AJIO = { adapter: "ajio", storeSlug: "ajio", domain: "ajio.com", externalId: "469581234_black", canonicalUrl: "https://www.ajio.com/p/469581234_black" } as const;
  const cases: [string, Expected][] = [
    ["https://www.ajio.com/puma-men-rs-x-sneakers/p/469581234_black", AJIO],
    ["https://www.ajio.com/p/469581234_black", AJIO],
    ["https://ajio.com/p/469581234_black/", AJIO],
    ["https://m.ajio.com/puma-men-rs-x-sneakers/p/469581234_black", AJIO],
    ["www.ajio.com/puma-men-rs-x-sneakers/p/469581234_black?utm_source=whatsapp&utm_medium=share", AJIO],
    ["https://www.ajio.com/puma-men-rs-x-sneakers/p/469581234_black?sizeSelected=7", AJIO],
    ["Check out this product on AJIO https://www.ajio.com/puma-men-rs-x-sneakers/p/469581234_black", AJIO],
    ["https://www.ajio.com/p/460422319004", { adapter: "ajio", externalId: "460422319004", canonicalUrl: "https://www.ajio.com/p/460422319004" }],
    [
      "https://luxe.ajio.com/hugo-boss-crew-neck-tee/p/469012345_navy",
      { adapter: "ajio", domain: "ajio.com", externalId: "469012345_navy", canonicalUrl: "https://luxe.ajio.com/p/469012345_navy" },
    ],
  ];
  it.each(cases)("%s", (input, expected) => {
    expect(parseProductUrl(input)).toMatchObject(expected);
  });

  it.each([
    "https://www.ajio.com/",
    "https://www.ajio.com/men-sneakers/c/830207010",
    "https://www.ajio.com/s/kids15-5609-60411",
    "https://www.ajio.com/p/",
    "https://www.ajio.com/p/not-a-code",
    "https://www.ajio.com.phish.example/p/469581234_black",
  ])("rejects %s", (input) => {
    expect(parseProductUrl(input)?.adapter).not.toBe("ajio");
  });
});

describe("parseProductUrl: Shopify", () => {
  const cases: [string, Expected][] = [
    [
      "https://superkicks.in/collections/sneakers/products/adidas-pw-adistar-jellyfish-white-white-white?variant=68415673368827",
      {
        adapter: "shopify",
        storeSlug: "superkicks-in",
        domain: "superkicks.in",
        externalId: "adidas-pw-adistar-jellyfish-white-white-white",
        // Known store: canonical uses the host the shop really serves from.
        canonicalUrl: "https://www.superkicks.in/products/adidas-pw-adistar-jellyfish-white-white-white",
      },
    ],
    ["https://www.superkicks.in/products/adidas-pw-adistar-jellyfish-white-white-white", { adapter: "shopify", storeSlug: "superkicks-in", externalId: "adidas-pw-adistar-jellyfish-white-white-white" }],
    ["https://www.nobero.com/products/classic-hoodie-copy", { adapter: "shopify", storeSlug: "nobero-com", externalId: "classic-hoodie-copy", canonicalUrl: "https://nobero.com/products/classic-hoodie-copy" }],
    ["https://www.wearcomet.com/en-in/products/apex-red-velvet", { adapter: "shopify", externalId: "apex-red-velvet", canonicalUrl: "https://www.wearcomet.com/products/apex-red-velvet" }],
    ["https://www.wearcomet.com/en/collections/new/products/apex-red-velvet", { adapter: "shopify", externalId: "apex-red-velvet" }],
    ["crepdogcrew.com/products/ultra-basics-sweatshirt-grey", { adapter: "shopify", storeSlug: "crepdogcrew-com", externalId: "ultra-basics-sweatshirt-grey" }],
    ["https://www.snitch.co.in/products/Self-Design-Slim-Fit-Shirt-4LSFS0005-02", { adapter: "shopify", externalId: "self-design-slim-fit-shirt-4lsfs0005-02" }],
    ["https://www.snitch.co.in/products/self-design-slim-fit-shirt-4lsfs0005-02.js", { adapter: "shopify", externalId: "self-design-slim-fit-shirt-4lsfs0005-02" }],
    ["https://www.snitch.co.in/products/self-design-slim-fit-shirt-4lsfs0005-02/", { adapter: "shopify", externalId: "self-design-slim-fit-shirt-4lsfs0005-02" }],
    ["New drop 🔥 https://limitededt.in/products/complete-clean-kit?utm_source=ig&utm_medium=story", { adapter: "shopify", storeSlug: "limitededt-in", externalId: "complete-clean-kit" }],
    // Unknown shops are assumed to be Shopify; the fetch fails clearly if they aren't.
    [
      "https://www.somestreetwear.in/products/boxy-tee-black?variant=1",
      { adapter: "shopify", storeSlug: "somestreetwear-in", domain: "somestreetwear.in", externalId: "boxy-tee-black", canonicalUrl: "https://www.somestreetwear.in/products/boxy-tee-black" },
    ],
    ["https://cool-kicks.myshopify.com/products/dunk-low", { adapter: "shopify", storeSlug: "cool-kicks-myshopify-com", domain: "cool-kicks.myshopify.com", externalId: "dunk-low" }],
    [
      "https://shop.example.in/products/%E0%A4%95%E0%A5%81%E0%A4%B0%E0%A5%8D%E0%A4%A4%E0%A4%BE",
      { adapter: "shopify", externalId: "कुर्ता", canonicalUrl: "https://shop.example.in/products/%E0%A4%95%E0%A5%81%E0%A4%B0%E0%A5%8D%E0%A4%A4%E0%A4%BE" },
    ],
  ];
  it.each(cases)("%s", (input, expected) => {
    expect(parseProductUrl(input)).toMatchObject(expected);
  });

  it.each([
    "https://superkicks.in/products/",
    "https://superkicks.in/products/a/b",
    "https://superkicks.in/collections/sneakers",
    "https://superkicks.in/pages/products/x",
    // Never let a pasted link point the server at internal addresses.
    "http://127.0.0.1/products/x",
    "http://localhost:3000/products/x",
    "http://169.254.169.254/products/x",
    "http://[::1]/products/x",
    "https://printer.local/products/x",
    "https://db.internal/products/x",
    "http://redis/products/x",
  ])("rejects %s", (input) => {
    expect(parseProductUrl(input)).toBeNull();
  });
});

describe("parseProductUrl: demo store", () => {
  const ctx: FetchContext = { demoStoreBaseUrl: "http://localhost:3000" };

  it("matches listings on the configured host", () => {
    expect(parseProductUrl("http://localhost:3000/demo-store/p/sunset-runner-2", ctx)).toEqual({
      adapter: "demo",
      storeSlug: "demo",
      domain: "localhost:3000",
      externalId: "sunset-runner-2",
      canonicalUrl: "http://localhost:3000/demo-store/p/sunset-runner-2",
    });
  });

  it("strips query strings, fragments and trailing slashes; finds the link in share text", () => {
    const parsed = parseProductUrl("Try this: http://localhost:3000/demo-store/p/chai-chill-tee/?ref=landing#sizes", ctx);
    expect(parsed).toMatchObject({ adapter: "demo", externalId: "chai-chill-tee", canonicalUrl: "http://localhost:3000/demo-store/p/chai-chill-tee" });
  });

  it("supports a base URL with a path prefix and a www host", () => {
    const parsed = parseProductUrl("https://www.aagaya.in/app/demo-store/p/lokal-cargo", { demoStoreBaseUrl: "https://aagaya.in/app/" });
    expect(parsed).toMatchObject({ adapter: "demo", externalId: "lokal-cargo", canonicalUrl: "https://aagaya.in/app/demo-store/p/lokal-cargo", domain: "aagaya.in" });
  });

  it.each([
    ["no demo base configured", "http://localhost:3000/demo-store/p/sunset-runner-2", {}],
    ["different port", "http://localhost:4000/demo-store/p/sunset-runner-2", ctx],
    ["different host", "https://evil.example/demo-store/p/sunset-runner-2", ctx],
    ["not a listing path", "http://localhost:3000/demo-store", ctx],
    ["bad id", "http://localhost:3000/demo-store/p/..%2F..%2Fadmin", ctx],
  ] as const)("returns null: %s", (_name, input, c) => {
    expect(parseProductUrl(input, c)).toBeNull();
  });
});

describe("parseProductUrl: junk and mixed input", () => {
  it.each([
    "",
    "   ",
    "hello world",
    "size 9.5 please, e.g. UK 9",
    "https://",
    "https://example.com/foo",
    "https://www.amazon.in/dp/B0CHX1W1XY",
    "https://www.flipkart.com/puma-sneakers/p/itm6f1a2b3c4d5e6",
    "mailto:hello@myntra.com",
  ])("%j -> null", (input) => {
    expect(parseProductUrl(input)).toBeNull();
  });

  it("only ever returns canonical https URLs, whatever wraps the link", () => {
    for (const input of ["ftp://www.myntra.com/24183542", "javascript:alert(1)//www.myntra.com/24183542", "<a href=\"https://www.myntra.com/24183542\">x</a>"]) {
      expect(parseProductUrl(input)?.canonicalUrl).toBe("https://www.myntra.com/24183542");
    }
  });

  it("skips unsupported links and takes the first supported one", () => {
    const text = "See https://www.amazon.in/dp/B0CHX1W1XY or better https://www.ajio.com/p/469581234_black and https://www.myntra.com/24183542";
    expect(parseProductUrl(text)).toMatchObject({ adapter: "ajio", externalId: "469581234_black" });
  });

  it("gives the same listing id for different URLs of the same listing", () => {
    const ids = [
      "https://www.myntra.com/sports-shoes/puma/puma-men-xyz/24183542/buy?utm_source=a",
      "m.myntra.com/24183542",
      "Check this https://myntra.com/sports-shoes/puma/other-slug/24183542",
    ].map((u) => parseProductUrl(u));
    expect(new Set(ids.map((p) => `${p?.storeSlug}:${p?.externalId}:${p?.canonicalUrl}`)).size).toBe(1);
  });
});
