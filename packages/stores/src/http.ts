import { StoreFetchError, type FetchContext } from "./types";

export const DEFAULT_TIMEOUT_MS = 15_000;
/** Product pages are 0.1–1 MB; anything far bigger is not a page we can use. */
const MAX_BODY_BYTES = 8 * 1024 * 1024;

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
  redirect?: "follow" | "manual";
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

type FetchFn = (url: string, init: { headers: Record<string, string>; redirect: "follow" | "manual"; signal: AbortSignal }) => Promise<Response>;

/**
 * GET with browser-like headers, a hard timeout (ctx.timeoutMs, also bounding the body read),
 * caller cancellation (ctx.signal) and an optional proxy (ctx.proxyUrl).
 * Failures always surface as StoreFetchError with a kind the scheduler can act on.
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

  let res: Response;
  let body = "";
  try {
    const doFetch = proxyUrl ? await proxiedFetch(proxyUrl) : (globalThis.fetch as FetchFn);
    res = await doFetch(url, { headers, redirect: opts.redirect ?? "follow", signal });
    if (opts.skipBody) await res.body?.cancel().catch(() => {});
    else body = await readBody(res);
  } catch (err) {
    throw toFetchError(err, url, timeoutMs, ctx.signal);
  }

  if (!opts.allowStatus?.includes(res.status)) {
    const failure = classifyResponse(res.status, body, url);
    if (failure) throw failure;
  }
  return { status: res.status, url: res.url || url, headers: res.headers, body, receivedAt: new Date() };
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
  const detail = code ?? e?.cause?.message ?? e?.message ?? String(err);
  return new StoreFetchError("network", `request failed (${detail}): ${url}`, { cause: err });
}

async function readBody(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      throw new StoreFetchError("parse", `response body exceeds ${MAX_BODY_BYTES} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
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
