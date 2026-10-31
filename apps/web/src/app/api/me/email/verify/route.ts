import { GUEST_ALERTS_MESSAGE, sendEmailVerification } from "@/server/account";
import { json, route } from "@/server/http";
import { assertNotGuest, requireUser } from "@/server/session";

/** (Re)send the confirmation link for the current address. Rate-limited per user. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  assertNotGuest(user, GUEST_ALERTS_MESSAGE);
  return json(await sendEmailVerification(user));
});
