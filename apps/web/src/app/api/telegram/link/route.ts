import { getDb } from "@aagaya/db";
import { createTelegramLink, GUEST_ALERTS_MESSAGE } from "@/server/account";
import { json, route } from "@/server/http";
import { LIMITS, rateLimit } from "@/server/rate-limit";
import { assertNotGuest, requireUser } from "@/server/session";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  assertNotGuest(user, GUEST_ALERTS_MESSAGE);
  await rateLimit(LIMITS.telegramLinkUser, user.id);
  return json(await createTelegramLink(getDb(), user));
});
