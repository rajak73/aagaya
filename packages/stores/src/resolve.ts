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
 * - bit.ly, tinyurl.com: generic shorteners that answer with a plain 301 + Location.
 */
export const SHORTLINK_HOSTS: ReadonlySet<string> = new Set(["myntr.it", "ajiio.in", "bit.ly", "tinyurl.com"]);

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

  const shortLinks = extractUrls(input).filter(isShortLink);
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

async function expand(start: URL, ctx: FetchContext): Promise<ParsedProductUrl | null> {
  let current = start;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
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
    current = next;
  }
  return null;
}
