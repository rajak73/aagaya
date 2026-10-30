import type { ApiErrorCode } from "@/lib/contracts";

export const ERROR_STATUS: Record<ApiErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  INVALID_URL: 400,
  UNSUPPORTED_STORE: 422,
  PRODUCT_NOT_FOUND: 404,
  STORE_BLOCKED: 503,
  UPSTREAM_ERROR: 502,
  NOT_WATCHABLE: 422,
  OTP_INVALID: 400,
  OTP_EXPIRED: 400,
  CHANNEL_NOT_CONFIGURED: 503,
  WAITLIST_ONLY: 403,
  INTERNAL: 500,
};

const DEFAULT_MESSAGE: Record<ApiErrorCode, string> = {
  BAD_REQUEST: "Invalid request",
  UNAUTHORIZED: "Please log in",
  FORBIDDEN: "Not allowed",
  NOT_FOUND: "Not found",
  RATE_LIMITED: "Too many requests, slow down",
  INVALID_URL: "We couldn't find a product link in that text",
  UNSUPPORTED_STORE: "We don't support that store yet",
  PRODUCT_NOT_FOUND: "The store says this product doesn't exist",
  STORE_BLOCKED: "The store is not responding to us right now, try again in a few minutes",
  UPSTREAM_ERROR: "Couldn't read that product page, try again shortly",
  NOT_WATCHABLE: "That size is in stock, set a target price to get a price-drop alert",
  OTP_INVALID: "Wrong code",
  OTP_EXPIRED: "That code has expired, request a new one",
  CHANNEL_NOT_CONFIGURED: "This channel isn't set up yet",
  WAITLIST_ONLY: "AaGaya is in private beta. Join the waitlist and we'll track this for you at launch",
  INTERNAL: "Something went wrong",
};

/** An expected failure that maps 1:1 to an `ApiError` response. */
export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  /** Sent as Retry-After on 429/503. */
  readonly retryAfterSec?: number;

  constructor(code: ApiErrorCode, message?: string, opts: { retryAfterSec?: number; cause?: unknown } = {}) {
    super(message ?? DEFAULT_MESSAGE[code], { cause: opts.cause });
    this.name = "AppError";
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.retryAfterSec = opts.retryAfterSec;
  }
}

export const isAppError = (e: unknown): e is AppError => e instanceof AppError;

/** Postgres SQLSTATE of a driver error, also when drizzle wraps it in DrizzleQueryError. */
export function pgErrorCode(err: unknown): string | undefined {
  for (let e: unknown = err, depth = 0; e && typeof e === "object" && depth < 3; e = (e as { cause?: unknown }).cause, depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
  }
  return undefined;
}

export const isUniqueViolation = (err: unknown) => pgErrorCode(err) === "23505";
