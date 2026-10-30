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
