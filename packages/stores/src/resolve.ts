import { httpGet } from "./http";
import { parseProductUrl, parseUrl } from "./registry";
import { extractUrls, normalizeHost } from "./url";
import { StoreFetchError, type FetchContext, type ParsedProductUrl } from "./types";

/**
 * Share/short-link hosts we expand. Only these are ever requested, so pasted text can't make the
 * server fetch arbitrary URLs.
 * - myntr.it, ajiio.in: the short links in Myntra/AJIO share and deal posts (EarnKaro-style
 *   affiliate shortener on S3/CloudFront). Verified: myntr.it/<code> -> 301 to
 *   trackingv3.linkredirect.in/visitretailer/...?dl=<store URL>; we read `dl` and stop there.
 *   Unknown codes answer 403 (S3 AccessDenied) — re-checked live 2026-10-31.
 * - ajio.page.link: AJIO app shares (Firebase Dynamic Links). See FIREBASE_LINK_HOSTS.
 * - bit.ly, tinyurl.com: generic shorteners that answer with a plain 301 + Location.
 */
export const SHORTLINK_HOSTS: ReadonlySet<string> = new Set(["myntr.it", "ajiio.in", "ajio.page.link", "bit.ly", "tinyurl.com"]);

/**
 * Firebase Dynamic Links hosts. Since FDL's shutdown (Aug 2025) Google answers short links with
 * HTTP 200 and its "durable deep link" page instead of a redirect (verified live 2026-10-31 on
 * ajio.page.link). With `?d=1` that page embeds the link's destination in its `ds:0` data, which is
 * read from the body (never followed). Long links (`?link=<store URL>`) need no request at all.
 */
const FIREBASE_LINK_HOSTS: ReadonlySet<string> = new Set(["ajio.page.link"]);
/** The durable-link page is ~40 KB. */
const FIREBASE_PAGE_MAX_BYTES = 512 * 1024;

const MAX_HOPS = 5;
const DEFAULT_RESOLVE_TIMEOUT_MS = 10_000;

/**
 * Like parseProductUrl, but also expands known share short links by following their redirects
 * (headers only, bodies are never downloaded) until a supported store URL appears.
 * Returns null when nothing in the input leads to a supported listing.
 * Throws StoreFetchError (network / rate_limited) only if a short link couldn't be expanded.
 */
export async function resolveProductUrl(input: string, ctx: FetchContext = {}): Promise<ParsedProductUrl | null> {
  const direct = parseProductUrl(input, ctx);
  if (direct) return direct;

  const shortLinks = extractUrls(input).filter(isShortLink).map(toHttps);
  if (!shortLinks.length) return null;

  // One deadline for the whole expansion, however many hops it takes.
  const timeoutMs = ctx.timeoutMs ?? DEFAULT_RESOLVE_TIMEOUT_MS;
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = ctx.signal ? AbortSignal.any([deadline, ctx.signal]) : deadline;
  const hopCtx: FetchContext = { ...ctx, timeoutMs, signal };

  for (const link of shortLinks) {
    const parsed = await expand(link, hopCtx);
    if (parsed) return parsed;
  }
  return null;
}

const isShortLink = (url: URL) => SHORTLINK_HOSTS.has(normalizeHost(url.hostname));

/** Every allowlisted shortener serves https; never send a short link over plain http. */
function toHttps(url: URL): URL {
  if (url.protocol === "https:") return url;
  const out = new URL(url);
  out.protocol = "https:";
  out.port = "";
  return out;
}

async function expand(start: URL, ctx: FetchContext): Promise<ParsedProductUrl | null> {
  let current = start;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    if (FIREBASE_LINK_HOSTS.has(normalizeHost(current.hostname))) return expandFirebaseLink(current, ctx);
    const res = await httpGet(current.href, ctx, {
      redirect: "manual",
      skipBody: true,
      // 4xx means a dead or unknown short code: not an error, just nothing to resolve.
      allowStatus: [400, 401, 403, 404, 410],
    });
    const location = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !location) return null;

    let next: URL;
    try {
      next = new URL(location, current);
    } catch (cause) {
      throw new StoreFetchError("parse", `short link ${start.href} redirected to an invalid URL`, { cause });
    }
    const parsed = parseUrl(next, ctx);
    if (parsed) return parsed;
    if (!isShortLink(next)) return null; // a tracker or unsupported site: never follow it
    current = toHttps(next);
  }
  return null;
}

async function expandFirebaseLink(link: URL, ctx: FetchContext): Promise<ParsedProductUrl | null> {
  const url = new URL(link);
  url.searchParams.set("d", "1");
  const res = await httpGet(url.href, ctx, {
    redirect: "manual",
    allowStatus: [400, 401, 403, 404, 410],
    maxBytes: FIREBASE_PAGE_MAX_BYTES,
  });
  // Before the shutdown FDL answered with a redirect to the destination.
  const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
  const targets = location ? [location] : res.status === 200 ? firebaseLinkTargets(res.body) : [];
  for (const target of targets) {
    try {
      const parsed = parseUrl(new URL(target, link), ctx);
      if (parsed) return parsed;
    } catch {
      // not a URL
    }
  }
  return null;
}

/**
 * Destination URLs embedded in Google's durable-deep-link page:
 * `AF_initDataCallback({key: 'ds:0', hash: '1', data:[null,null,"https://www.ajio.com/…/p/…",…], sideChannel: {}})`.
 */
export function firebaseLinkTargets(html: string): string[] {
  const chunk = /AF_initDataCallback\(\{key:\s*'ds:0'[^]*?data:(\[[^]*?\]),\s*sideChannel/.exec(html)?.[1];
  if (!chunk) return [];
  let data: unknown;
  try {
    data = JSON.parse(chunk);
  } catch {
    return [];
  }
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string" && /^https?:\/\//i.test(v)) out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
  };
  walk(data);
  return out;
}
