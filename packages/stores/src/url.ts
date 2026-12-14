import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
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

/**
 * True for any address a server-side fetch must never reach: private, loopback, link-local, CGNAT,
 * multicast, reserved and documentation ranges, and IPv6 forms that embed such an IPv4 address
 * (IPv4-mapped in either notation, IPv4-compatible, NAT64 64:ff9b::/96, 6to4 2002::/16). Anything that
 * is not an IP address at all also counts as private (fail closed).
 */
export function isPrivateAddress(ip: string): boolean {
  const addr = ip.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (isIP(addr) === 4) return isPrivateV4(addr.split(".").map(Number));
  const g = isIP(addr) === 6 ? ipv6Groups(addr) : null;
  if (!g) return true;
  const zeroUntil = (n: number) => g.slice(0, n).every((x) => x === 0);
  const v4At = (hi: number, lo: number) => [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff];
  if (zeroUntil(5) && g[5] === 0xffff) return isPrivateV4(v4At(g[6]!, g[7]!)); // ::ffff:a.b.c.d (also ::ffff:7f00:1)
  if (zeroUntil(6)) return isPrivateV4(v4At(g[6]!, g[7]!)); // ::, ::1 and IPv4-compatible ::a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b) {
    if (g.slice(2, 6).every((x) => x === 0)) return isPrivateV4(v4At(g[6]!, g[7]!)); // NAT64 64:ff9b::/96
    return true; // 64:ff9b:1::/48 local-use NAT64
  }
  if (g[0] === 0x2002) return isPrivateV4(v4At(g[1]!, g[2]!)); // 6to4 embeds the IPv4 address
  if (g[0] === 0x2001 && g[1]! < 0x200) return true; // 2001::/23 IETF protocol assignments (incl. Teredo)
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // 100::/64 discard
  const first = g[0]!;
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xff80) === 0xfe80 || // fe80::/10 link-local and fec0::/10 site-local
    (first & 0xff00) === 0xff00 // multicast
  );
}

function isPrivateV4([a = 0, b = 0, c = 0]: number[]): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // IETF protocol assignments, TEST-NET-1
    (a === 192 && b === 88 && c === 99) || // 6to4 relay anycast
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) || // TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // TEST-NET-3
    a >= 224 // multicast and reserved
  );
}

/** The eight 16-bit groups of an IPv6 address (with "::" expanded and a dotted IPv4 tail converted), or null. */
function ipv6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase();
  const dotted = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(2).map(Number) as [number, number, number, number];
    s = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0) return null;
  const groups = [...head, ...Array<string>(fill).fill("0"), ...tail].map((x) => (/^[0-9a-f]{1,4}$/.test(x) ? parseInt(x, 16) : NaN));
  return groups.length === 8 && groups.every((x) => !Number.isNaN(x)) ? groups : null;
}

/**
 * A dns.lookup replacement for outgoing connections to user-supplied hosts: it resolves the name and
 * refuses the connection when any answer is a non-public address. Used as the connect-time lookup of
 * the fetch dispatcher, it checks the very address the socket connects to, so a DNS answer that changes
 * after assertPublicHost (DNS rebinding) cannot reach the server's own network.
 */
export function publicOnlyLookup(
  hostname: string,
  options: LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
): void {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, []);
    const list = addresses as LookupAddress[];
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
      const refused: NodeJS.ErrnoException = new Error(`${hostname} resolves to a non-public address`);
      refused.code = NOT_PUBLIC;
      return callback(refused, []);
    }
    if (options.all) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
}

/** Error code of a connection refused by publicOnlyLookup. */
export const NOT_PUBLIC = "ENOTPUBLIC";
