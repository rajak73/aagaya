import { isIP } from "node:net";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createLogger } from "@aagaya/shared";
import type { ApiError } from "@/lib/contracts";
import { appUrl } from "./config";
import { AppError, isAppError } from "./errors";

const log = createLogger("web:api");

const NO_STORE = { "Cache-Control": "no-store" };

export function json<T>(data: T, init: ResponseInit = {}): NextResponse<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", NO_STORE["Cache-Control"]);
  return NextResponse.json(data, { ...init, headers });
}

export function errorResponse(err: unknown): NextResponse<ApiError> {
  const e = isAppError(err) ? err : new AppError("INTERNAL", undefined, { cause: err });
  if (e.code === "INTERNAL") log.error("unhandled error", { err: e.cause ?? err });
  const headers: Record<string, string> = {};
  if (e.retryAfterSec !== undefined) headers["Retry-After"] = String(Math.max(1, Math.ceil(e.retryAfterSec)));
  return json<ApiError>({ error: { code: e.code, message: e.message } }, { status: e.status, headers });
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Wrap a route handler: CSRF checks for mutating methods, and every thrown error becomes an
 * `ApiError` response with the right status. Handlers just throw AppError.
 */
export function route<C>(handler: (req: NextRequest, ctx: C) => Promise<Response>) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    try {
      if (!SAFE_METHODS.has(req.method)) assertSameOriginJson(req);
      return await handler(req, ctx);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

const isJsonType = (ct: string) => /^application\/([\w.+-]+\+)?json\s*(;|$)/i.test(ct.trim());

/**
 * CSRF defence on top of SameSite=Lax: a cross-site page can only send "simple" content types
 * without a CORS preflight (which we never answer), so anything that isn't JSON is rejected,
 * and requests a browser marks as cross-origin are refused outright. Non-browser clients send
 * neither Origin nor Sec-Fetch-Site and aren't a CSRF vector.
 */
function assertSameOriginJson(req: NextRequest) {
  const ct = req.headers.get("content-type");
  if (ct && !isJsonType(ct)) throw new AppError("BAD_REQUEST", "Content-Type must be application/json");

  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new AppError("FORBIDDEN", "Cross-site request refused");

  const origin = req.headers.get("origin");
  if (origin) {
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new AppError("FORBIDDEN", "Cross-site request refused");
    }
    const allowed = new Set([new URL(appUrl()).host, req.headers.get("x-forwarded-host"), req.headers.get("host")]);
    if (!allowed.has(originHost)) throw new AppError("FORBIDDEN", "Cross-site request refused");
  }
}

/**
 * Parse and validate a JSON body. Missing/non-JSON bodies and schema failures are BAD_REQUEST.
 * `messages` replaces the validation message for a top-level field with a friendlier one.
 */
export async function readJson<S extends z.ZodType>(
  req: Request,
  schema: S,
  opts: { messages?: Partial<Record<string, string>> } = {},
): Promise<z.infer<S>> {
  const ct = req.headers.get("content-type");
  if (!ct || !isJsonType(ct)) throw new AppError("BAD_REQUEST", "Content-Type must be application/json");
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new AppError("BAD_REQUEST", "Body is not valid JSON");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const friendly = issue?.path.length ? opts.messages?.[String(issue.path[0])] : undefined;
    if (friendly) throw new AppError("BAD_REQUEST", friendly);
    const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    throw new AppError("BAD_REQUEST", issue ? `${where}${issue.message}` : "Invalid request body");
  }
  return parsed.data;
}

/** Positive integer path id; anything else is a 404 (never a 500 or a DB error). */
export function parseId(raw: string): number {
  if (!/^\d{1,15}$/.test(raw)) throw new AppError("NOT_FOUND");
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError("NOT_FOUND");
  return id;
}

/** "1.2.3.4", "1.2.3.4:5678", "[2001:db8::1]:443", "2001:db8::1%eth0" -> the bare address, or null. */
export function parseIp(raw: string | null | undefined): string | null {
  let v = raw?.trim();
  if (!v) return null;
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(v);
  if (bracketed) v = bracketed[1]!;
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(v)) v = v.replace(/:\d+$/, "");
  v = v.replace(/%.*$/, "").toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(v);
  if (mapped) v = mapped[1]!;
  return isIP(v) ? v : null;
}

/** Eight 16-bit groups of an IPv6 address (handles "::" and an embedded IPv4 tail). */
function ipv6Groups(ip: string): number[] {
  let addr = ip;
  const v4 = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(addr);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number];
    addr = `${addr.slice(0, v4.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = "", tail] = addr.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined && tail !== "" ? tail.split(":") : [];
  const fill = tail !== undefined ? Array(8 - h.length - t.length).fill("0") : [];
  return [...h, ...fill, ...t].map((g) => parseInt(g, 16) || 0);
}

/**
 * Rate-limit key for an address: IPv4 as is, IPv6 by its /64 (one subscriber usually gets a
 * whole /64, so per-address keys would let a single client rotate through billions of them).
 */
export function ipRateKey(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  return `${ipv6Groups(ip)
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}

/**
 * Client IP. With CLIENT_IP_HEADER set (e.g. "cf-connecting-ip" behind Cloudflare) that header
 * is trusted; otherwise the right-most X-Forwarded-For entry, i.e. the address our own reverse
 * proxy saw (Vercel overwrites the header; nginx / ALB append to it). Next fills XFF with the
 * socket address when absent but passes a client-sent one through, so without a proxy in front
 * it is spoofable; deploy behind one.
 */
export function clientIp(req: Request): string {
  const header = process.env.CLIENT_IP_HEADER?.trim();
  if (header) {
    const fromEdge = parseIp(req.headers.get(header)?.split(",")[0]);
    if (fromEdge) return fromEdge;
  }
  const xff = req.headers.get("x-forwarded-for");
  const last = xff?.split(",").map((s) => s.trim()).filter(Boolean).pop();
  return parseIp(last) ?? parseIp(req.headers.get("x-real-ip")) ?? "unknown";
}

/** Rate-limit key for the request's client (see ipRateKey). */
export const clientKey = (req: Request) => ipRateKey(clientIp(req));

export const userAgent = (req: Request) => req.headers.get("user-agent")?.slice(0, 300) ?? null;

/** Context of a route with one dynamic `[id]` segment. */
export interface IdRouteContext {
  params: Promise<{ id: string }>;
}
