import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveProductUrl, StoreFetchError } from "../src/index";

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
