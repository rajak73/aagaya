import { STORE_ADAPTERS } from "@aagaya/shared";
import { describe, expect, it } from "vitest";
import { extractUrls, getAdapter, KNOWN_STORES, parseProductUrl } from "../src/index";
import { extractAssignedJson } from "../src/json";
import { isPrivateAddress, isPublicHostname } from "../src/url";

describe("KNOWN_STORES", () => {
  it("has unique slugs and www-less domains, and leaves the demo store to the seed", () => {
    expect(new Set(KNOWN_STORES.map((s) => s.slug)).size).toBe(KNOWN_STORES.length);
    expect(new Set(KNOWN_STORES.map((s) => s.domain)).size).toBe(KNOWN_STORES.length);
    expect(KNOWN_STORES.every((s) => !s.domain.startsWith("www.") && s.adapter !== "demo")).toBe(true);
    expect(KNOWN_STORES.find((s) => s.slug === "myntra")).toMatchObject({ name: "Myntra", adapter: "myntra", domain: "myntra.com", accentColor: "#ff3f6c" });
    expect(KNOWN_STORES.find((s) => s.slug === "ajio")).toMatchObject({ adapter: "ajio", domain: "ajio.com" });
  });

  it("only exposes KnownStore fields", () => {
    for (const s of KNOWN_STORES) expect(Object.keys(s).sort()).toEqual(expect.arrayContaining(["adapter", "domain", "name", "slug"]));
    expect(KNOWN_STORES.some((s) => "webHost" in s)).toBe(false);
  });

  it("parses a product URL of every listed store to that store's slug", () => {
    for (const store of KNOWN_STORES) {
      const url =
        store.adapter === "myntra"
          ? `https://www.${store.domain}/24183542`
          : store.adapter === "ajio"
            ? `https://www.${store.domain}/p/469581234_black`
            : `https://${store.domain}/products/some-handle`;
      expect(parseProductUrl(url), store.slug).toMatchObject({ adapter: store.adapter, storeSlug: store.slug, domain: store.domain });
    }
  });
});

describe("getAdapter", () => {
  it.each(STORE_ADAPTERS)("has an adapter for %s", (id) => {
    expect(getAdapter(id).id).toBe(id);
  });

  it("throws for unknown ids", () => {
    expect(() => getAdapter("flipkart" as never)).toThrow(/unknown store adapter/);
  });
});

describe("extractUrls", () => {
  it("finds links with or without a scheme and trims trailing punctuation", () => {
    expect(extractUrls("a https://x.in/a?b=1, b www.y.com/p. c z.co.in! and (https://w.in/q)").map((u) => u.href)).toEqual([
      "https://x.in/a?b=1",
      "https://www.y.com/p",
      "https://z.co.in/",
      "https://w.in/q",
    ]);
    expect(extractUrls("no links, just 9.5 and UK 8")).toEqual([]);
  });
});

describe("extractAssignedJson", () => {
  it("finds the right global and copes with braces inside strings", () => {
    const html = `<script>window.__myx_deviceType__ = 'desktop';</script><script>window.__myx = {"a":"}{\\"","b":[1,{"c":"</script>"}]};var x=1</script>`;
    expect(extractAssignedJson(html, "window.__myx")).toEqual({ a: '}{"', b: [1, { c: "</script>" }] });
  });

  it("returns undefined for missing or non-JSON assignments", () => {
    expect(extractAssignedJson("<script>window.__myx = undefined</script>", "window.__myx")).toBeUndefined();
    expect(extractAssignedJson("<script>window.__myx = {a: 1}</script>", "window.__myx")).toBeUndefined();
    expect(extractAssignedJson("<script>window.__myx = {\"a\": 1</script>", "window.__myx")).toBeUndefined();
  });
});

describe("public host checks (SSRF guard)", () => {
  it.each(["10.1.2.3", "127.0.0.1", "169.254.169.254", "172.20.0.1", "192.168.1.1", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"])(
    "%s is private",
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );
  it.each([
    "::ffff:7f00:1", // IPv4-mapped loopback in hex form
    "::127.0.0.1",
    "64:ff9b::10.0.0.1", // NAT64 to a private address
    "64:ff9b:1::1",
    "2002:a00:1::1", // 6to4 of 10.0.0.1
    "2001::1", // Teredo
    "2001:db8::1",
    "100::1",
    "fec0::1",
    "ff02::1",
    "192.0.0.8",
    "192.0.2.1",
    "198.51.100.7",
    "203.0.113.9",
    "240.0.0.1",
    "not-an-ip",
  ])("%s is private or reserved", (ip) => expect(isPrivateAddress(ip)).toBe(true));
  it.each(["23.227.38.65", "8.8.8.8", "172.32.0.1", "2606:4700::1111", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::1"])(
    "%s is public",
    (ip) => expect(isPrivateAddress(ip)).toBe(false),
  );

  it("rejects IP literals and internal names", () => {
    expect(isPublicHostname("superkicks.in")).toBe(true);
    for (const h of ["localhost", "redis", "10.0.0.1", "[::1]", "nas.local", "api.internal", "foo.test"]) expect(isPublicHostname(h), h).toBe(false);
  });
});
