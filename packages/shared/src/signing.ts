import { createHmac, timingSafeEqual } from "node:crypto";
import { notificationRedirectPath } from "./links";

// Server-only (node:crypto): import from "@aagaya/shared/signing", never from the package root,
// which client components also import.

const SIG_LENGTH = 16; // 96 bits of base64url

/** Signature for a notification's tracking link, so ids can't be enumerated to fake clicks or reads. */
export function notificationLinkSig(notificationId: number, secret: string): string {
  return createHmac("sha256", secret).update(`n:${notificationId}`).digest("base64url").slice(0, SIG_LENGTH);
}

export function verifyNotificationLinkSig(notificationId: number, sig: string, secret: string): boolean {
  const expected = Buffer.from(notificationLinkSig(notificationId, secret));
  const given = Buffer.from(sig);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** "/r/n/<id>.<sig>" */
export const signedNotificationPath = (notificationId: number, secret: string) =>
  notificationRedirectPath(notificationId, notificationLinkSig(notificationId, secret));

/**
 * Compact signed token carrying a small JSON payload with an expiry, e.g. an email-confirmation link.
 * `purpose` is mixed into the MAC so a token minted for one use can't be replayed for another.
 */
export function signToken(purpose: string, payload: object, ttlSec: number, secret: string): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec })).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(`${purpose}:${body}`).digest("base64url")}`;
}

/** Payload of a valid, unexpired token for `purpose`, else null. */
export function verifyToken<T extends object>(purpose: string, token: string, secret: string): T | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${purpose}:${body}`).digest("base64url"));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString()) as T & { exp?: number };
    if (typeof data.exp !== "number" || data.exp < Date.now() / 1000) return null;
    return data;
  } catch {
    return null;
  }
}
