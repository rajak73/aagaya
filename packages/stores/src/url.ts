import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { StoreFetchError } from "./types";

// http(s) URLs, or scheme-less "host.tld/path" (people often copy links without the scheme).
const URL_IN_TEXT =
  /\bhttps?:\/\/[^\s<>"'`]+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?::\d{2,5})?(?:\/[^\s<>"'`]*)?/gi;

/**
 * Every URL in a piece of pasted text, in order of appearance, e.g. from
 * "Check out this product on Myntra! https://www.myntra.com/...". Missing schemes become https.
 */
export function extractUrls(text: string): URL[] {
  const out: URL[] = [];
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const raw = trimTrailingPunctuation(match[0]);
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      out.push(new URL(withScheme));
    } catch {
      // Not a URL after all.
    }
  }
  return out;
}

function trimTrailingPunctuation(s: string): string {
  let out = s;
  for (;;) {
    const last = out.at(-1);
    if (!last) return out;
    if (".,;:!?'\"»…".includes(last)) {
      out = out.slice(0, -1);
      continue;
    }
    const open = { ")": "(", "]": "[", "}": "{" }[last];
    if (open && count(out, last) > count(out, open)) {
      out = out.slice(0, -1);
      continue;
    }
    return out;
  }
}

const count = (s: string, ch: string) => s.split(ch).length - 1;

/** Lower-case hostname without a trailing dot or a leading "www.". */
export function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
}

/** True if `host` is `domain` or a subdomain of it. */
export function isHostOf(host: string, domain: string): boolean {
  const h = normalizeHost(host);
  return h === domain || h.endsWith(`.${domain}`);
}

/**
 * URLs nested in query parameters of redirect/affiliate wrappers, e.g.
 * trackingv3.linkredirect.in/visitretailer/2468?dl=https%3A%2F%2Fmyntra.com%2F... or google.com/url?q=...
 */
export function nestedUrls(url: URL): URL[] {
  const out: URL[] = [];
  for (const value of url.searchParams.values()) {
    const v = value.trim();
    if (!/^(https?:\/\/|www\.)/i.test(v)) continue;
    try {
      out.push(new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`));
    } catch {
      // ignore
    }
  }
  return out;
}

/** Decode a path segment without throwing on malformed escapes. */
export function decodeSegment(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Sync check that a pasted hostname could be a public website: a dotted name, not an IP
 * literal and not an internal-only suffix. Generic adapters (unknown Shopify domains) must
 * pass this before we make server-side requests to user-supplied hosts.
 */
export function isPublicHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") || isIP(h.replace(/^\[|\]$/g, ""))) return false;
  return !/\.(local|localhost|internal|intranet|lan|home|corp|test|example|invalid|arpa)$/.test(h);
}

/**
 * Resolve `hostname` and refuse private, loopback and link-local addresses, so a pasted
 * "https://my-store.example/products/x" can't make the server probe its own network (SSRF).
 */
export async function assertPublicHost(hostname: string): Promise<void> {
  if (!isPublicHostname(hostname)) {
    throw new StoreFetchError("not_found", `${hostname} is not a public store domain`);
  }
  let addresses: { address: string }[];
  try {
    addresses = await lookup(hostname, { all: true });
  } catch (cause) {
    const code = (cause as { code?: string }).code;
    if (code === "ENOTFOUND") throw new StoreFetchError("not_found", `domain ${hostname} does not exist`, { cause });
    throw new StoreFetchError("network", `DNS lookup failed for ${hostname}: ${code ?? cause}`, { cause });
  }
  const bad = addresses.find((a) => isPrivateAddress(a.address));
  if (bad) throw new StoreFetchError("not_found", `${hostname} resolves to a non-public address`);
}

export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (isIP(v4) === 4) {
    const [a = 0, b = 0] = v4.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}
