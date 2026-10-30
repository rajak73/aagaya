import { describe, expect, it } from "vitest";
import { SNAPSHOT_LIMITS, clean, sanitizeSnapshot } from "../src/sanitize";
import type { ParsedProductUrl, ProductSnapshot, VariantSnapshot } from "../src/types";

const parsed: ParsedProductUrl = {
  adapter: "shopify",
  storeSlug: "superkicks-in",
  domain: "superkicks.in",
  externalId: "dunk-low",
  canonicalUrl: "https://www.superkicks.in/products/dunk-low",
};

const variant = (i: number, over: Partial<VariantSnapshot> = {}): VariantSnapshot => ({
  externalId: String(1000 + i),
  sizeLabel: `UK ${i}`,
  colorLabel: null,
  optionValues: { Size: `UK ${i}` },
  inStock: true,
  pricePaise: 999_00,
  mrpPaise: 999_00,
  sortOrder: i,
  ...over,
});

const snap = (over: Partial<ProductSnapshot> = {}): ProductSnapshot => ({
  externalId: "dunk-low",
  canonicalUrl: "https://www.superkicks.in/products/dunk-low",
  title: "Dunk Low",
  brand: "Nike",
  imageUrl: "https://cdn.shopify.com/x.jpg",
  colorLabel: null,
  currency: "INR",
  pricePaise: 999_00,
  mrpPaise: 999_00,
  variants: [variant(7), variant(8)],
  fetchedAt: new Date("2026-10-31T00:00:00Z"),
  ...over,
});

describe("sanitizeSnapshot", () => {
  it("passes a normal snapshot through unchanged", () => {
    expect(sanitizeSnapshot(snap(), parsed)).toEqual(snap());
  });

  it(`rejects more than ${SNAPSHOT_LIMITS.variants} variants as parse`, () => {
    const ok = Array.from({ length: SNAPSHOT_LIMITS.variants }, (_, i) => variant(i));
    expect(sanitizeSnapshot(snap({ variants: ok }), parsed).variants).toHaveLength(300);
    expect(() => sanitizeSnapshot(snap({ variants: [...ok, variant(300)] }), parsed)).toThrow(
      expect.objectContaining({ kind: "parse", message: expect.stringContaining("301 variants") }),
    );
  });

  it.each([
    ["another domain", "https://evil.example/products/dunk-low"],
    ["a look-alike domain", "https://superkicks.in.evil.example/products/dunk-low"],
    ["plain http", "http://www.superkicks.in/products/dunk-low"],
    ["credentials", "https://u:p@www.superkicks.in/products/dunk-low"],
    ["not a URL", "javascript:alert(1)"],
  ])("rejects a canonical URL on %s as parse", (_name, canonicalUrl) => {
    expect(() => sanitizeSnapshot(snap({ canonicalUrl }), parsed)).toThrow(expect.objectContaining({ kind: "parse" }));
  });

  it("accepts the store's subdomains, and http + port for the demo store only", () => {
    expect(sanitizeSnapshot(snap({ canonicalUrl: "https://shop.superkicks.in/products/x" }), parsed).canonicalUrl).toBe("https://shop.superkicks.in/products/x");
    const demo: ParsedProductUrl = { adapter: "demo", storeSlug: "demo", domain: "localhost:3000", externalId: "x", canonicalUrl: "http://localhost:3000/demo-store/p/x" };
    expect(sanitizeSnapshot(snap({ externalId: "x", canonicalUrl: "http://localhost:3000/demo-store/p/x" }), demo).canonicalUrl).toBe("http://localhost:3000/demo-store/p/x");
    expect(() => sanitizeSnapshot(snap({ canonicalUrl: "http://evil.example:3000/demo-store/p/x" }), demo)).toThrow(expect.objectContaining({ kind: "parse" }));
  });

  it("trims, collapses and clamps strings", () => {
    const out = sanitizeSnapshot(
      snap({
        title: `  Dunk\n\tLow\u0000 ${"Retro ".repeat(60)}`,
        brand: "N".repeat(100),
        colorLabel: "  Black /  White ",
        variants: [
          variant(1, {
            sizeLabel: ` ${"UK 9 ".repeat(20)}`,
            colorLabel: "C".repeat(50),
            optionValues: { [`Size${" x".repeat(40)}`]: "V".repeat(80), Empty: "  ", Fine: "M" },
          }),
        ],
      }),
      parsed,
    );
    expect(out.title.startsWith("Dunk Low Retro Retro")).toBe(true);
    expect(Array.from(out.title)).toHaveLength(SNAPSHOT_LIMITS.title);
    expect(out.title.endsWith("…")).toBe(true);
    expect(out.brand).toHaveLength(SNAPSHOT_LIMITS.brand);
    expect(out.colorLabel).toBe("Black / White");
    const v = out.variants[0]!;
    expect(v.sizeLabel.length).toBeLessThanOrEqual(SNAPSHOT_LIMITS.label);
    expect(v.colorLabel).toHaveLength(SNAPSHOT_LIMITS.label);
    const [[key, value], fine] = Object.entries(v.optionValues);
    expect(key!.length).toBeLessThanOrEqual(SNAPSHOT_LIMITS.optionName);
    expect(value).toHaveLength(SNAPSHOT_LIMITS.optionValue);
    expect(fine).toEqual(["Fine", "M"]);
    expect(Object.keys(v.optionValues)).toHaveLength(2); // the blank value is dropped
  });

  it("never cuts an emoji in half", () => {
    const s = clean("👟".repeat(50), 10)!;
    expect(Array.from(s)).toHaveLength(10);
    expect(s).toBe(`${"👟".repeat(9)}…`);
  });

  it.each([
    ["data:image/svg+xml,<svg/>", null],
    ["javascript:alert(1)", null],
    ["//cdn.example/x.jpg", null],
    [`https://cdn.example/${"x".repeat(3000)}.jpg`, null],
    ["http://localhost:3000/demo/x.svg", "http://localhost:3000/demo/x.svg"],
    ["https://cdn.shopify.com/a.jpg?v=1", "https://cdn.shopify.com/a.jpg?v=1"],
  ])("imageUrl %s -> %s", (imageUrl, expected) => {
    expect(sanitizeSnapshot(snap({ imageUrl }), parsed).imageUrl).toBe(expected);
  });

  it("rejects a snapshot without a title, a size without a label, or without a listing id", () => {
    expect(() => sanitizeSnapshot(snap({ title: " \n " }), parsed)).toThrow(expect.objectContaining({ kind: "parse" }));
    expect(() => sanitizeSnapshot(snap({ variants: [variant(1, { sizeLabel: "  " })] }), parsed)).toThrow(expect.objectContaining({ kind: "parse" }));
    expect(() => sanitizeSnapshot(snap({ externalId: "" }), parsed)).toThrow(expect.objectContaining({ kind: "parse" }));
  });
});
