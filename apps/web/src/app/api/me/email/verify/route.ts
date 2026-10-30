import { sendEmailVerification } from "@/server/account";
import { json, route } from "@/server/http";
import { requireUser } from "@/server/session";

/** (Re)send the confirmation link for the current address. Rate-limited per user. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  return json(await sendEmailVerification(user));
});
