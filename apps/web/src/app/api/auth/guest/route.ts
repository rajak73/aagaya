import { getDb } from "@aagaya/db";
import { createGuestSession, deleteSession } from "@/server/auth";
import { clientIp, clientKey, json, route, userAgent } from "@/server/http";
import { LIMITS, rateLimit, spendSharedBudget } from "@/server/rate-limit";
import { getRequestUser, sessionToken, setSessionCookie } from "@/server/session";

/**
 * POST /api/auth/guest: a guest session for the demo store, no OTP (pre-launch production has no
 * WhatsApp to deliver codes). Already logged in (guest or not): returns that user unchanged.
 */
export const POST = route(async (req) => {
  const current = await getRequestUser(req);
  if (current) return json({ user: current });

  // Fail open: a Redis blip shouldn't break the demo; the worst case is a few extra guest rows.
  await rateLimit(LIMITS.guestIp, clientKey(req), {
    failOpen: true,
    message: "Too many demo sessions from your network, try again in a while",
  });
  const ip = clientIp(req);
  await spendSharedBudget(LIMITS.guestGlobal, {
    message: "Lots of people are trying the demo right now, try again in a minute",
    alert: "GUEST SESSION BUDGET EXHAUSTED: refusing guest sessions for the rest of this window (possible scripted flood)",
    context: { ip },
  });

  const db = getDb();
  // A stale or expired cookie may still name a session row: drop it.
  await deleteSession(db, sessionToken(req));
  const session = await createGuestSession(db, { ip, userAgent: userAgent(req) });
  const res = json({ user: session.user });
  setSessionCookie(res, session.token, session.expiresAt);
  return res;
});
