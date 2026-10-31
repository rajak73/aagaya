import { getDb } from "@aagaya/db";
import { createLogger } from "@aagaya/shared";
import { OtpVerifyBody } from "@/lib/contracts";
import { deleteSession, verifyOtp } from "@/server/auth";
import { clientIp, clientKey, json, readJson, route, userAgent } from "@/server/http";
import { LIMITS, rateLimit } from "@/server/rate-limit";
import { sessionToken, setSessionCookie, setWaitlistCookie } from "@/server/session";
import { waitlistEntryIdForPhone } from "@/server/waitlist";

const log = createLogger("web:otp-verify");

export const POST = route(async (req) => {
  const body = await readJson(req, OtpVerifyBody);
  const ip = clientIp(req);
  await rateLimit(LIMITS.otpVerifyIp, clientKey(req));
  const db = getDb();
  const session = await verifyOtp(db, { phone: body.phone, code: body.code, ip, userAgent: userAgent(req) });
  // Always a fresh session on login; whatever this browser had before is revoked.
  await deleteSession(db, sessionToken(req));
  const res = json({ user: session.user });
  setSessionCookie(res, session.token, session.expiresAt);
  // Proving the number also proves the waitlist entry: "already on the list" on a new device is
  // recovered by logging in. Best effort: the login itself already succeeded.
  if (session.user.phone) {
    const entryId = await waitlistEntryIdForPhone(db, session.user.phone).catch((err: unknown) => {
      log.warn("waitlist lookup after login failed", { err });
      return null;
    });
    if (entryId !== null) setWaitlistCookie(res, entryId);
  }
  return res;
});
