import { createServer } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_JSON_BYTES, MAX_REDIRECTS, classifyResponse, detectBotWall, httpGet } from "../src/http";
import { StoreFetchError } from "../src/types";
import { fixture, startServer, type TestServer } from "./helpers";

describe("classifyResponse", () => {
  it.each([
    [404, "not_found", false],
    [410, "not_found", false],
    [429, "rate_limited", true],
    [401, "blocked", true],
    [403, "blocked", true],
    [500, "network", true],
    [502, "network", true],
    [503, "network", true],
    [400, "parse", true],
    [405, "parse", true],
  ] as const)("HTTP %i -> %s", (status, kind, retryable) => {
    const err = classifyResponse(status, "", "https://store.example/p/1");
    expect(err).toBeInstanceOf(StoreFetchError);
    expect(err).toMatchObject({ kind, httpStatus: status, retryable });
  });

  it.each([200, 204, 301, 302])("HTTP %i with ordinary content is fine", (status) => {
    expect(classifyResponse(status, "<html><head><title>Puma Shoes | Store</title></head></html>")).toBeNull();
  });

  it("recognises Akamai's Access Denied page (as served by AJIO) even with HTTP 200", () => {
    expect(classifyResponse(200, fixture("ajio/access-denied.html"))).toMatchObject({ kind: "blocked", httpStatus: 200 });
    expect(classifyResponse(403, fixture("ajio/access-denied.html"))?.message).toContain("Akamai");
  });

  it("recognises a Cloudflare challenge served as 503 as blocked, not a server error", () => {
    const page = '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>';
    expect(classifyResponse(503, page)).toMatchObject({ kind: "blocked" });
  });
});

describe("detectBotWall", () => {
  it.each([
    ["DataDome", '<html><body><script src="https://ct.captcha-delivery.com/c.js"></script></body></html>'],
    ["PerimeterX", '<html><body><div id="px-captcha"></div></body></html>'],
    ["Imperva", "<html><head><title>Pardon Our Interruption</title></head></html>"],
    ["captcha", "<html><head><title>Captcha Challenge</title></head></html>"],
  ])("detects %s", (name, body) => {
    expect(detectBotWall(body)).toBe(name);
  });

  it("ignores real product pages that merely load captcha scripts", () => {
    expect(detectBotWall(fixture("myntra/pdp-41856819.html"))).toBeNull();
    expect(detectBotWall(fixture("ajio/pdp-700189364_black.html"))).toBeNull();
    const bigPage = `<html><head><title>Sneaker | Shop</title></head><body>${"x".repeat(70_000)}<script src="https://www.google.com/recaptcha/api.js"></script><div class="px-captcha-note"></div></body></html>`;
    expect(detectBotWall(bigPage)).toBeNull();
  });

  it("ignores JSON", () => {
    expect(detectBotWall(fixture("shopify/superkicks.in.json"))).toBeNull();
  });
});

describe("httpGet against a local server", () => {
  let server: TestServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it("sends desktop-browser headers with an Indian English locale", async () => {
    server = await startServer((_req, res) => res.end("ok"));
    const res = await httpGet(`${server.url}/p/1`);
    expect(res.status).toBe(200);
    expect(res.body).toBe("ok");
    const h = server.requests[0]!.headers;
    expect(h["user-agent"]).toMatch(/Mozilla\/5\.0 .+Chrome\/\d+/);
    expect(h["accept-language"]).toMatch(/^en-IN/);
    expect(h.accept).toContain("text/html");
    expect(h["sec-fetch-dest"]).toBe("document");
  });

  it("uses XHR-style headers and a JSON Accept for the xhr profile", async () => {
    server = await startServer((_req, res) => res.end("{}"));
    await httpGet(server.url, {}, { profile: "xhr" });
    expect(server.requests[0]!.headers).toMatchObject({ accept: expect.stringContaining("application/json"), "sec-fetch-dest": "empty" });
  });

  it("follows redirects and reports the final URL", async () => {
    server = await startServer((req, res) => {
      if (req.url === "/old") {
        res.writeHead(301, { location: "/new" });
        res.end();
      } else res.end("moved here");
    });
    // Plain-http hops are only allowed when asked for (the demo store); see "redirect hardening".
    const res = await httpGet(`${server.url}/old`, {}, { allowHttp: true });
    expect(res.url).toBe(`${server.url}/new`);
    expect(res.body).toBe("moved here");
  });

  it("refuses a plain-http hop unless allowed, without requesting it", async () => {
    server = await startServer((req, res) => {
      if (req.url === "/old") {
        res.writeHead(302, { location: "/new" });
        res.end();
      } else res.end("should not be fetched");
    });
    await expect(httpGet(`${server.url}/old`)).rejects.toMatchObject({ kind: "blocked", message: expect.stringContaining("non-https") });
    expect(server.requests.map((r) => r.url)).toEqual(["/old"]);
  });

  it("refuses a redirect to another host even when http is allowed", async () => {
    server = await startServer((_req, res) => {
      res.writeHead(301, { location: "http://169.254.169.254/latest/meta-data/" });
      res.end();
    });
    await expect(httpGet(server.url, {}, { allowHttp: true })).rejects.toMatchObject({
      kind: "blocked",
      message: expect.stringContaining("refused redirect off 127.0.0.1"),
    });
    expect(server.requests).toHaveLength(1);
  });

  it("checks the status before reading the body: an endless error page is not downloaded", async () => {
    let written = 0;
    server = await startServer((_req, res) => {
      res.writeHead(404, { "content-type": "text/html" });
      const chunk = "<p>not here</p>".repeat(4096); // ~60 KB
      const timer = setInterval(() => {
        written += chunk.length;
        if (!res.write(chunk)) return;
      }, 1);
      res.on("close", () => clearInterval(timer));
    });
    await expect(httpGet(server.url, { timeoutMs: 5_000 })).rejects.toMatchObject({ kind: "not_found", httpStatus: 404 });
    expect(written).toBeLessThan(8 * 1024 * 1024);
  });

  it("caps usable bodies at maxBytes (2 MB for JSON APIs)", async () => {
    server = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ variants: [], pad: "x".repeat(MAX_JSON_BYTES) }));
    });
    await expect(httpGet(server.url, {}, { maxBytes: MAX_JSON_BYTES })).rejects.toMatchObject({
      kind: "parse",
      message: expect.stringContaining(`exceeds ${MAX_JSON_BYTES} bytes`),
    });
    // The same body is fine under the default (HTML) cap.
    await expect(httpGet(server.url)).resolves.toMatchObject({ status: 200 });
  });

  it("maps 404 to not_found and 429 to rate_limited", async () => {
    server = await startServer((req, res) => {
      res.writeHead(req.url === "/gone" ? 404 : 429);
      res.end();
    });
    await expect(httpGet(`${server.url}/gone`)).rejects.toMatchObject({ kind: "not_found", httpStatus: 404, retryable: false });
    await expect(httpGet(`${server.url}/busy`)).rejects.toMatchObject({ kind: "rate_limited", httpStatus: 429 });
  });

  it("returns allowed statuses to the caller instead of throwing", async () => {
    server = await startServer((_req, res) => {
      res.writeHead(401);
      res.end("login");
    });
    await expect(httpGet(server.url, {}, { allowStatus: [401] })).resolves.toMatchObject({ status: 401, body: "login" });
  });

  it("times out slow responses as a retryable network error", async () => {
    server = await startServer((_req, res) => {
      setTimeout(() => res.end("late"), 2_000).unref();
    });
    const started = Date.now();
    await expect(httpGet(server.url, { timeoutMs: 150 })).rejects.toMatchObject({ kind: "network", retryable: true, message: expect.stringContaining("timed out after 150ms") });
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it("times out a body that trickles in too slowly", async () => {
    server = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.write("<html>");
      setTimeout(() => res.end("</html>"), 2_000).unref();
    });
    await expect(httpGet(server.url, { timeoutMs: 200 })).rejects.toMatchObject({ kind: "network" });
  });

  it("honours the caller's abort signal", async () => {
    server = await startServer((_req, res) => {
      setTimeout(() => res.end("late"), 2_000).unref();
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    await expect(httpGet(server.url, { signal: controller.signal, timeoutMs: 5_000 })).rejects.toMatchObject({ kind: "network", message: expect.stringContaining("aborted") });
  });

  it("maps a refused connection to network", async () => {
    server = await startServer((_req, res) => res.end());
    const url = server.url;
    await server.close();
    server = undefined;
    await expect(httpGet(url)).rejects.toMatchObject({ kind: "network", message: expect.stringContaining("ECONNREFUSED") });
  });

  it("maps a bot wall served with 200 to blocked", async () => {
    server = await startServer((_req, res) => res.end(fixture("ajio/access-denied.html")));
    await expect(httpGet(server.url)).rejects.toMatchObject({ kind: "blocked" });
  });

  it("tunnels through the proxy when configured, and bypasses it when told to", async () => {
    const proxy = await startConnectProxy();
    server = await startServer((_req, res) => res.end("hello"));
    try {
      const viaProxy = await httpGet(`${server.url}/x`, { proxyUrl: proxy.url });
      expect(viaProxy.body).toBe("hello");
      expect(proxy.tunnels).toEqual([new URL(server.url).host]);
      await httpGet(`${server.url}/x`, { proxyUrl: proxy.url }, { useProxy: false });
      expect(proxy.tunnels).toHaveLength(1);
    } finally {
      await proxy.close();
    }
  }, 20_000); // includes the first (lazy) load of undici, slow on a busy machine

  it("publicOnly refuses at connect time when the name resolves to a private address (DNS rebinding)", async () => {
    server = await startServer((_req, res) => res.end("internal"));
    const { port } = new URL(server.url);
    // Without the guard the same request reaches the local server.
    expect((await httpGet(`http://localhost:${port}/x`, {}, { allowHttp: true })).body).toBe("internal");
    const before = server.requests.length;
    await expect(httpGet(`http://localhost:${port}/x`, {}, { allowHttp: true, publicOnly: true })).rejects.toMatchObject({
      kind: "not_found",
      message: expect.stringContaining("non-public address"),
    });
    await expect(httpGet(`${server.url}/x`, {}, { allowHttp: true, publicOnly: true })).rejects.toMatchObject({ kind: "not_found" });
    expect(server.requests.length).toBe(before);
  }, 20_000); // includes the first (lazy) load of undici

  it("maps an unreachable proxy to network", async () => {
    server = await startServer((_req, res) => res.end("direct"));
    await expect(httpGet(server.url, { proxyUrl: "http://127.0.0.1:9", timeoutMs: 2_000 })).rejects.toMatchObject({ kind: "network" });
  }, 20_000);
});

describe("redirect hardening", () => {
  afterEach(() => vi.unstubAllGlobals());
  const redirect = (location: string, status = 301) => new Response(null, { status, headers: { location } });

  function mockFetch(routes: Record<string, () => Response>) {
    const fn = vi.fn(async (url: string, _init?: RequestInit) => {
      const route = routes[url];
      if (!route) throw new Error(`unexpected request to ${url}`);
      return route();
    });
    vi.stubGlobal("fetch", fn);
    return fn;
  }

  it("follows https hops within the store's domain and its subdomains, never letting fetch follow", async () => {
    const fetchMock = mockFetch({
      "https://store.example/products/a.js": () => redirect("https://www.store.example/products/a.js"),
      "https://www.store.example/products/a.js": () => redirect("/products/b.js", 302),
      "https://www.store.example/products/b.js": () => redirect("https://cdn.shop.store.example/b.js", 307),
      "https://cdn.shop.store.example/b.js": () => new Response('{"ok":true}'),
    });
    const res = await httpGet("https://store.example/products/a.js", {}, { allowedDomain: "store.example" });
    expect(res).toMatchObject({ status: 200, url: "https://cdn.shop.store.example/b.js", body: '{"ok":true}' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const call of fetchMock.mock.calls) expect(call[1]).toMatchObject({ redirect: "manual" });
  });

  it.each([
    ["another domain", "https://evil.example/steal", "off store.example"],
    ["a look-alike domain", "https://store.example.evil.example/x", "off store.example"],
    ["an http downgrade", "http://www.store.example/x", "non-https"],
    ["a non-standard port", "https://www.store.example:6379/x", "non-standard port"],
    ["embedded credentials", "https://user:pw@www.store.example/x", "credentials"],
    ["a non-web scheme", "file:///etc/passwd", "non-https"],
  ])("refuses a redirect to %s", async (_name, location, why) => {
    const fetchMock = mockFetch({ "https://www.store.example/products/a": () => redirect(location) });
    await expect(httpGet("https://www.store.example/products/a", {}, { allowedDomain: "store.example" })).rejects.toMatchObject({
      kind: "blocked",
      message: expect.stringContaining(why),
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it(`gives up after ${MAX_REDIRECTS} hops`, async () => {
    let n = 0;
    const fetchMock = vi.fn(async () => redirect(`https://store.example/hop/${++n}`, 302));
    vi.stubGlobal("fetch", fetchMock);
    await expect(httpGet("https://store.example/start")).rejects.toMatchObject({
      kind: "blocked",
      message: expect.stringContaining(`more than ${MAX_REDIRECTS} redirects`),
    });
    expect(fetchMock).toHaveBeenCalledTimes(MAX_REDIRECTS + 1);
  });

  it("defaults the allowed domain to the requested host without www.", async () => {
    mockFetch({
      "https://www.myntra.com/123": () => redirect("https://m.myntra.com/123"),
      "https://m.myntra.com/123": () => new Response("ok"),
    });
    await expect(httpGet("https://www.myntra.com/123")).resolves.toMatchObject({ body: "ok" });
    mockFetch({ "https://www.myntra.com/456": () => redirect("https://myntra.example/456") });
    await expect(httpGet("https://www.myntra.com/456")).rejects.toMatchObject({ kind: "blocked" });
  });

  it("runs the per-hop host check (DNS guard for user-supplied shops)", async () => {
    mockFetch({ "https://shop.example/a": () => redirect("https://internal.shop.example/a") });
    const checkRedirectHost = vi.fn(async (host: string) => {
      throw new StoreFetchError("not_found", `${host} resolves to a non-public address`);
    });
    await expect(httpGet("https://shop.example/a", {}, { checkRedirectHost })).rejects.toMatchObject({ kind: "not_found" });
    expect(checkRedirectHost).toHaveBeenCalledWith("internal.shop.example");
  });

  it("redirect: manual returns the 3xx untouched (short-link expansion)", async () => {
    mockFetch({ "https://bit.ly/x": () => redirect("https://anywhere.example/") });
    await expect(httpGet("https://bit.ly/x", {}, { redirect: "manual", skipBody: true })).resolves.toMatchObject({ status: 301 });
  });
});

/** Minimal HTTP CONNECT proxy (how undici's ProxyAgent and residential proxies tunnel). */
async function startConnectProxy() {
  const tunnels: string[] = [];
  const server = createServer((_req, res) => {
    res.writeHead(405);
    res.end();
  });
  server.on("connect", (req, client, head) => {
    tunnels.push(req.url ?? "");
    const [host, port] = (req.url ?? "").split(":");
    const upstream = connect(Number(port), host, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on("error", () => client.destroy());
    client.on("error", () => upstream.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    tunnels,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
