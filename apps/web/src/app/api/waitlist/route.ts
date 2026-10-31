import { getDb } from "@aagaya/db";
import { JoinWaitlistBody } from "@/lib/contracts";
import { clientIp, clientKey, json, readJson, route, userAgent } from "@/server/http";
import { LIMITS, rateLimit } from "@/server/rate-limit";
import { setWaitlistCookie, waitlistEntryId } from "@/server/session";
import { EMAIL_MESSAGE, joinWaitlist, PHONE_MESSAGE } from "@/server/waitlist";

/** POST /api/waitlist: join (idempotent per phone). Sets the waitlist cookie for a new entry or the caller's own. */
export const POST = route(async (req) => {
  // Fail open: losing a sign-up to a Redis blip costs more than a few unthrottled requests.
  await rateLimit(LIMITS.waitlistJoinIp, clientKey(req), {
    failOpen: true,
    message: "Too many sign-ups from your network, try again in a while",
  });
  const body = await readJson(req, JoinWaitlistBody, { messages: { phone: PHONE_MESSAGE, email: EMAIL_MESSAGE } });
  const outcome = await joinWaitlist(getDb(), {
    body,
    cookieEntryId: waitlistEntryId(req),
    userAgent: userAgent(req),
    ip: clientIp(req),
  });
  const res = json(outcome.response);
  if (outcome.cookieEntryId !== null) setWaitlistCookie(res, outcome.cookieEntryId);
  return res;
});
