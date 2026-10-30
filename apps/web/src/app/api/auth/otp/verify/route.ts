import { getDb } from "@aagaya/db";
import { OtpVerifyBody } from "@/lib/contracts";
import { deleteSession, verifyOtp } from "@/server/auth";
import { clientIp, clientKey, json, readJson, route, userAgent } from "@/server/http";
import { LIMITS, rateLimit } from "@/server/rate-limit";
import { sessionToken, setSessionCookie } from "@/server/session";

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
  return res;
});
