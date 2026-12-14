import { StoreFetchError, type FetchContext } from "./types";
import { isIP } from "node:net";
import { isHostOf, isPrivateAddress, normalizeHost, NOT_PUBLIC, publicOnlyLookup } from "./url";

export const DEFAULT_TIMEOUT_MS = 15_000;
/** Product pages are 0.1–1 MB; anything far bigger is not a page we can use. */
export const MAX_HTML_BYTES = 8 * 1024 * 1024;
/** JSON APIs (Shopify's .js) answer in a few KB to a few hundred KB. */
export const MAX_JSON_BYTES = 2 * 1024 * 1024;
/** Error responses are only sniffed for bot walls, never parsed, so only their start is read. */
const ERROR_BODY_BYTES = 128 * 1024;
export const MAX_REDIRECTS = 5;

const CHROME_VERSION = "141";
export const USER_AGENT = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_VERSION}.0.0.0 Safari/537.36`;

export const ACCEPT = {
  html: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
  json: "application/json, text/plain, */*",
} as const;

const CLIENT_HINTS = {
  "sec-ch-ua": `"Google Chrome";v="${CHROME_VERSION}", "Not?A_Brand";v="8", "Chromium";v="${CHROME_VERSION}"`,
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"macOS"',
};

/**
 * Header sets a desktop Chrome sends. "navigate" = typing the URL in the address bar,
 * "xhr" = a same-origin fetch() from the store's own page, "api" = our own services (no disguise).
 * Node's fetch always sends `sec-fetch-mode: cors` and overrides any value we set, so it's omitted.
 * The navigate set is the one Myntra and AJIO accepted in live testing (2026-10-30); change with care.
 */
const PROFILES = {
  navigate: {
    "user-agent": USER_AGENT,
    "accept-language": "en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7",
    ...CLIENT_HINTS,
    "sec-fetch-dest": "document",
    "sec-fetch-site": "none",
    "sec-fetch-user": "?1",
    "upgrade-insecure-requests": "1",
  },
  xhr: {
    "user-agent": USER_AGENT,
    "accept-language": "en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7",
    ...CLIENT_HINTS,
    "sec-fetch-dest": "empty",
    "sec-fetch-site": "same-origin",
  },
  api: { "user-agent": "AaGaya/1.0 (+https://aagaya.in)" },
} satisfies Record<string, Record<string, string>>;

export interface HttpGetOptions {
  profile?: keyof typeof PROFILES;
  /** Accept header; defaults to HTML for "navigate", JSON otherwise. */
  accept?: string;
  headers?: Record<string, string>;
  /**
   * "follow" (default): follow up to MAX_REDIRECTS redirects, each hop checked against
   * `allowedDomain` / `allowHttp`. "manual": return the first 3xx as is (short-link expansion).
   */
  redirect?: "follow" | "manual";
  /**
   * Redirects may only lead to this domain or a subdomain of it. Defaults to the requested host
   * without "www.". Adapters pass the listing's store domain.
   */
  allowedDomain?: string;
  /** Allow plain-http redirect hops (and non-default ports). Only for the demo store, our own local server. */
  allowHttp?: boolean;
  /** Extra check per redirect hop, e.g. a DNS check for user-supplied shop domains. */
  checkRedirectHost?: (hostname: string) => Promise<void>;
  /**
   * Connect only to public addresses: the address is checked at connection time (the IP the socket
   * actually uses), closing the DNS-rebinding gap between checkRedirectHost/assertPublicHost and the
   * request. For user-supplied hosts. Not applied when the request goes through ctx.proxyUrl (the
   * proxy resolves the name, outside our network).
   */
  publicOnly?: boolean;
  /** Body cap for usable (2xx / allowed) responses. Default MAX_HTML_BYTES. */
  maxBytes?: number;
  /** Send through ctx.proxyUrl when it is set (default true). Off for our own services. */
  useProxy?: boolean;
  /** Return as soon as headers arrive and discard the body (redirect probing). */
  skipBody?: boolean;
  /** Statuses returned to the caller instead of being mapped to a StoreFetchError. */
  allowStatus?: readonly number[];
}

export interface HttpResponse {
  status: number;
  /** Final URL after redirects. */
  url: string;
  headers: Headers;
  body: string;
  receivedAt: Date;
}

type FetchFn = (url: string, init: { headers: Record<string, string>; redirect: "manual"; signal: AbortSignal }) => Promise<Response>;

/**
 * GET with browser-like headers, a hard timeout (ctx.timeoutMs, also bounding the body read),
 * caller cancellation (ctx.signal) and an optional proxy (ctx.proxyUrl).
 * Failures always surface as StoreFetchError with a kind the scheduler can act on.
 *
 * Redirects are followed by hand, never by fetch: every hop must be https and stay on the store's
 * domain, so a store (or anything answering for it) can't bounce the server to other hosts.
 * The status is checked before the body is read: error pages are only sniffed (bot walls), and
 * usable bodies are capped at `maxBytes`.
 */
export async function httpGet(url: string, ctx: FetchContext = {}, opts: HttpGetOptions = {}): Promise<HttpResponse> {
  const profile = opts.profile ?? "navigate";
  const headers: Record<string, string> = {
    ...PROFILES[profile],
    accept: opts.accept ?? (profile === "navigate" ? ACCEPT.html : ACCEPT.json),
    ...opts.headers,
  };
  const timeoutMs = ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const signal = ctx.signal
    ? AbortSignal.any([AbortSignal.timeout(timeoutMs), ctx.signal])
    : AbortSignal.timeout(timeoutMs);
  const proxyUrl = opts.useProxy === false ? undefined : ctx.proxyUrl;
  const rules: HopRules = {
    start: url,
    allowedDomain: normalizeHost(opts.allowedDomain ?? safeHostname(url)),
    allowHttp: opts.allowHttp ?? false,
    check: opts.checkRedirectHost,
  };

  let current = url;
  let res: Response | undefined;
  let body = "";
  try {
    const doFetch = proxyUrl ? await proxiedFetch(proxyUrl) : opts.publicOnly ? await publicOnlyFetch() : (globalThis.fetch as FetchFn);
    for (let hop = 0; ; hop++) {
      res = await doFetch(current, { headers, redirect: "manual", signal });
      const location = isRedirect(res.status) ? res.headers.get("location") : null;
      if (!location || opts.redirect === "manual") break;
      await discard(res);
      if (hop >= MAX_REDIRECTS) {
        throw new StoreFetchError("blocked", `more than ${MAX_REDIRECTS} redirects starting at ${url}`, { httpStatus: res.status });
      }
      current = await nextHop(current, location, rules);
    }
    const usable = res.status < 300 || Boolean(opts.allowStatus?.includes(res.status));
    if (opts.skipBody) await discard(res);
    else body = usable ? await readBody(res, opts.maxBytes ?? MAX_HTML_BYTES) : await readPrefix(res, ERROR_BODY_BYTES);
  } catch (err) {
    throw toFetchError(err, current, timeoutMs, ctx.signal);
  }

  if (!opts.allowStatus?.includes(res.status)) {
    const failure = classifyResponse(res.status, body, current);
    if (failure) throw failure;
  }
  return { status: res.status, url: res.url || current, headers: res.headers, body, receivedAt: new Date() };
}

interface HopRules {
  start: string;
  allowedDomain: string;
  allowHttp: boolean;
  check?: (hostname: string) => Promise<void>;
}

const isRedirect = (status: number) => status === 301 || status === 302 || status === 303 || status === 307 || status === 308;

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** Validate a redirect target; returns the absolute URL to request next. */
async function nextHop(from: string, location: string, rules: HopRules): Promise<string> {
  let next: URL;
  try {
    next = new URL(location, from);
  } catch (cause) {
    throw new StoreFetchError("parse", `${from} redirected to an invalid URL`, { cause });
  }
  const refuse = (why: string) =>
    new StoreFetchError("blocked", `refused redirect ${why}: ${from} -> ${next.protocol}//${next.host}${next.pathname} (from ${rules.start})`);
  if (next.protocol !== "https:" && !(rules.allowHttp && next.protocol === "http:")) throw refuse("to a non-https URL");
  if (next.username || next.password) throw refuse("to a URL with credentials");
  if (!rules.allowHttp && next.port !== "") throw refuse("to a non-standard port");
  if (!rules.allowedDomain || !isHostOf(next.hostname, rules.allowedDomain)) throw refuse(`off ${rules.allowedDomain || "the store"}`);
  await rules.check?.(next.hostname);
  return next.href;
}

/**
 * Map an HTTP response to the failure it represents, or null if it looks usable.
 * Bot walls are recognised by their markup because they are often served with 200.
 */
export function classifyResponse(status: number, body: string, url = ""): StoreFetchError | null {
  const where = url ? ` for ${url}` : "";
  const wall = detectBotWall(body);
  if (wall) return new StoreFetchError("blocked", `blocked by ${wall} (HTTP ${status})${where}`, { httpStatus: status });
  if (status === 404 || status === 410) return new StoreFetchError("not_found", `HTTP ${status}${where}`, { httpStatus: status });
  if (status === 429) return new StoreFetchError("rate_limited", `HTTP 429${where}`, { httpStatus: status });
  if (status === 401 || status === 403) return new StoreFetchError("blocked", `HTTP ${status}${where}`, { httpStatus: status });
  if (status >= 500) return new StoreFetchError("network", `HTTP ${status}${where}`, { httpStatus: status });
  if (status >= 300 && status < 400) return null; // only seen with redirect: "manual"
  if (status >= 400) return new StoreFetchError("parse", `unexpected HTTP ${status}${where}`, { httpStatus: status });
  return null;
}

const WALL_TITLES: [RegExp, string][] = [
  [/^access denied$/i, "Akamai"],
  [/^just a moment\.*$/i, "Cloudflare challenge"],
  [/attention required!? \| cloudflare/i, "Cloudflare"],
  [/pardon our interruption/i, "Imperva"],
  [/robot or human\??/i, "bot check"],
  [/are you (a )?(human|robot)/i, "bot check"],
  [/captcha/i, "captcha"],
];

const WALL_MARKERS: [RegExp, string][] = [
  [/errors\.edgesuite\.net|akamai reference #/i, "Akamai"],
  [/\/cdn-cgi\/challenge-platform\/|cf-chl-/i, "Cloudflare challenge"],
  [/captcha-delivery\.com/i, "DataDome"],
  [/px-captcha|_pxCaptcha/i, "PerimeterX"],
  [/_Incapsula_Resource|Incapsula incident/i, "Imperva"],
];

/** Name of the bot protection that produced this page, or null if it looks like real content. */
export function detectBotWall(body: string): string | null {
  if (!body) return null;
  const title = body.slice(0, 20_000).match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
  if (title) {
    for (const [re, name] of WALL_TITLES) if (re.test(title)) return name;
  }
  // Challenge pages are small; markers inside a full product page are just third-party scripts.
  if (body.length > 64 * 1024) return null;
  for (const [re, name] of WALL_MARKERS) if (re.test(body)) return name;
  return null;
}

function toFetchError(err: unknown, url: string, timeoutMs: number, callerSignal?: AbortSignal): StoreFetchError {
  if (err instanceof StoreFetchError) return err;
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  if (e?.name === "TimeoutError") return new StoreFetchError("network", `timed out after ${timeoutMs}ms: ${url}`, { cause: err });
  if (e?.name === "AbortError" || callerSignal?.aborted) {
    return new StoreFetchError("network", `request aborted: ${url}`, { cause: err });
  }
  const code = e?.cause?.code;
  if (code === NOT_PUBLIC) return new StoreFetchError("not_found", `${safeHostname(url) || url} resolves to a non-public address`, { cause: err });
  const detail = code ?? e?.cause?.message ?? e?.message ?? String(err);
  return new StoreFetchError("network", `request failed (${detail}): ${url}`, { cause: err });
}

/** Whole body, or a parse error once it grows past `maxBytes`. */
async function readBody(res: Response, maxBytes: number): Promise<string> {
  const { text, truncated } = await readUpTo(res, maxBytes);
  if (truncated) throw new StoreFetchError("parse", `response body exceeds ${maxBytes} bytes`, { httpStatus: res.status });
  return text;
}

/** At most the first `maxBytes` of the body; the rest is never downloaded. */
async function readPrefix(res: Response, maxBytes: number): Promise<string> {
  return (await readUpTo(res, maxBytes)).text;
}

async function readUpTo(res: Response, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) return { text: "", truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.byteLength > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - total));
      await reader.cancel().catch(() => {});
      return { text: Buffer.concat(chunks).toString("utf8"), truncated: true };
    }
    total += value.byteLength;
    chunks.push(value);
  }
  return { text: Buffer.concat(chunks).toString("utf8"), truncated: false };
}

async function discard(res: Response): Promise<void> {
  await res.body?.cancel().catch(() => {});
}

// undici is only loaded when a proxy is configured: the global fetch covers everything else,
// and the web app's bundler never has to deal with it. Agents are cached so connections are reused.
const proxyAgents = new Map<string, Promise<FetchFn>>();

function proxiedFetch(proxyUrl: string): Promise<FetchFn> {
  let pending = proxyAgents.get(proxyUrl);
  if (!pending) {
    pending = import("undici").then(({ ProxyAgent, fetch }) => {
      const dispatcher = new ProxyAgent(proxyUrl);
      // undici's own fetch must be used with its dispatcher (Node's bundled copy may differ in version).
      return ((url, init) => fetch(url, { ...init, dispatcher }) as unknown as Promise<Response>) satisfies FetchFn;
    });
    pending.catch(() => proxyAgents.delete(proxyUrl));
    proxyAgents.set(proxyUrl, pending);
  }
  return pending;
}

// User-supplied hosts: undici's fetch with a dispatcher whose connect-time DNS lookup refuses non-public
// addresses (url.ts publicOnlyLookup). Loaded lazily like the proxy agent, one agent for the process.
let publicOnly: Promise<FetchFn> | undefined;

function publicOnlyFetch(): Promise<FetchFn> {
  if (!publicOnly) {
    publicOnly = import("undici").then(({ Agent, fetch }) => {
      const dispatcher = new Agent({ connect: { lookup: publicOnlyLookup } });
      return (async (url, init) => {
        // An IP literal is connected to without a DNS lookup, so check it here.
        const host = safeHostname(url).replace(/^\[|\]$/g, "");
        if (isIP(host) && isPrivateAddress(host)) {
          throw new TypeError("fetch failed", { cause: Object.assign(new Error(`${host} is not a public address`), { code: NOT_PUBLIC }) });
        }
        return fetch(url, { ...init, dispatcher }) as unknown as Promise<Response>;
      }) satisfies FetchFn;
    });
    publicOnly.catch(() => {
      publicOnly = undefined;
    });
  }
  return publicOnly;
}
