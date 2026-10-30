import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveProductUrl, StoreFetchError } from "../src/index";
import { firebaseLinkTargets } from "../src/resolve";
import { fixture } from "./helpers";

const redirect = (location: string, status = 301) => new Response(null, { status, headers: { location } });

// Real redirect observed for https://myntr.it/s2plMqP on 2026-10-30 (that one points at a search page).
const LINKREDIRECT = (dl: string) =>
  `https://trackingv3.linkredirect.in/visitretailer/2468?id=85410&shareid=s2plMqP&dl=${encodeURIComponent(dl)}&source=Default`;

describe("resolveProductUrl", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("doesn't touch the network for direct store links", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(resolveProductUrl("https://www.myntra.com/24183542/buy")).resolves.toMatchObject({ adapter: "myntra", externalId: "24183542" });
    await expect(resolveProductUrl("nothing to see here")).resolves.toBeNull();
    await expect(resolveProductUrl("https://example.com/products-we-like")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("expands a myntr.it share link and stops at the affiliate tracker without visiting it", async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === "https://myntr.it/AbC123") return redirect(LINKREDIRECT("https://myntra.com/tshirts/roadster/roadster-men-tee/24183542/buy"));
      throw new Error(`unexpected request to ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const parsed = await resolveProductUrl("Hey, check out this product on Myntra! https://myntr.it/AbC123");
    expect(parsed).toMatchObject({ adapter: "myntra", externalId: "24183542", canonicalUrl: "https://www.myntra.com/24183542" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Headers only: redirects are not followed automatically, so the tracker is never contacted.
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ redirect: "manual" });
  });

  it("follows chains of known shorteners", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "https://bit.ly/3xyz") return redirect("https://ajiio.in/q1w2e3", 302);
      if (url === "https://ajiio.in/q1w2e3") return redirect("https://www.ajio.com/puma-men-sneakers/p/469581234_black?utm_source=share");
      throw new Error(`unexpected request to ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(resolveProductUrl("bit.ly/3xyz")).resolves.toMatchObject({ adapter: "ajio", externalId: "469581234_black" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns null when a short link leads somewhere unsupported, without following it", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "https://myntr.it/s2plMqP") return redirect(LINKREDIRECT("https://myntra.com/van-heusen?sort=discount"));
      throw new Error(`unexpected request to ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(resolveProductUrl("https://myntr.it/s2plMqP")).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns null for dead short codes and redirect loops", async () => {
    vi.stubGlobal("fetch", async () => new Response("<Error>AccessDenied</Error>", { status: 403 }));
    await expect(resolveProductUrl("https://myntr.it/dead")).resolves.toBeNull();
    vi.stubGlobal("fetch", async (url: string) => redirect(url.endsWith("/a") ? "https://bit.ly/b" : "https://bit.ly/a"));
    await expect(resolveProductUrl("https://bit.ly/a")).resolves.toBeNull();
  });

  it("upgrades a pasted http short link to https", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "https://myntr.it/AbC123") return redirect(LINKREDIRECT("https://www.myntra.com/24183542"));
      throw new Error(`unexpected request to ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(resolveProductUrl("http://myntr.it/AbC123")).resolves.toMatchObject({ externalId: "24183542" });
  });

  it("throws a retryable error when the shortener is down", async () => {
    vi.stubGlobal("fetch", async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
    });
    const err = await resolveProductUrl("https://myntr.it/AbC123").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StoreFetchError);
    expect(err).toMatchObject({ kind: "network", retryable: true });
  });

  it("bounds the whole expansion by the timeout", async () => {
    vi.stubGlobal("fetch", (_url: string, init: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason))),
    );
    const started = Date.now();
    await expect(resolveProductUrl("https://bit.ly/slow", { timeoutMs: 100 })).rejects.toMatchObject({ kind: "network" });
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

// AJIO app shares are Firebase Dynamic Links. Since FDL's shutdown, ajio.page.link answers 200 with
// Google's "durable deep link" page; with ?d=1 the destination is in its ds:0 data. Fixtures are the
// live responses of 2026-10-31 for a real share code (desktop headers, ?d=1) and an unknown code.
describe("ajio.page.link (Firebase Dynamic Links)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const realPage = fixture("shortlinks/ajio-page-link-d1.html");
  const unknownPage = fixture("shortlinks/ajio-page-link-unknown.html");

  it("reads the destination from the durable-link page without visiting it", async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === "https://ajio.page.link/kLoLP9ESjPLzSL527?d=1") return new Response(realPage, { status: 200, headers: { "content-type": "text/html" } });
      throw new Error(`unexpected request to ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const parsed = await resolveProductUrl("Check out this product on AJIO https://ajio.page.link/kLoLP9ESjPLzSL527");
    expect(parsed).toMatchObject({ adapter: "ajio", externalId: "460526704_mustard", canonicalUrl: "https://www.ajio.com/p/460526704_mustard" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ redirect: "manual" });
  });

  it("extracts the ds:0 URLs", () => {
    expect(firebaseLinkTargets(realPage)).toEqual([
      "https://www.ajio.com/ajio-strappy-toe-ring-sandals/p/460526704_mustard",
      "https://www.ajio.com/ajio-strappy-toe-ring-sandals/p/460526704_mustard",
      "https://ajio.page.link/?link=https://www.ajio.com/ajio-strappy-toe-ring-sandals/p/460526704_mustard",
    ]);
    expect(firebaseLinkTargets(unknownPage)).toEqual([]);
    expect(firebaseLinkTargets("<html>nothing</html>")).toEqual([]);
  });

  it("returns null for an unknown code", async () => {
    vi.stubGlobal("fetch", async () => new Response(unknownPage, { status: 200 }));
    await expect(resolveProductUrl("https://ajio.page.link/Xq7hTz2")).resolves.toBeNull();
  });

  it("still handles the pre-shutdown redirect, and long links need no request", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      url === "https://ajio.page.link/old?d=1" ? redirect("https://www.ajio.com/p/469581234_black", 302) : new Response("", { status: 404 }),
    );
    await expect(resolveProductUrl("https://ajio.page.link/old")).resolves.toMatchObject({ externalId: "469581234_black" });

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      resolveProductUrl("https://ajio.page.link/?link=https://www.ajio.com/p/469581234_black&apn=com.ril.ajio&isi=1113425372"),
    ).resolves.toMatchObject({ externalId: "469581234_black" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never follows a destination that isn't a supported store", async () => {
    const page = realPage.replaceAll("https://www.ajio.com/ajio-strappy-toe-ring-sandals/p/460526704_mustard", "https://phish.example/p/460526704_mustard");
    const fetchMock = vi.fn(async () => new Response(page, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(resolveProductUrl("https://ajio.page.link/kLoLP9ESjPLzSL527")).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
