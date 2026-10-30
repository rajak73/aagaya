import { getDb } from "@aagaya/db";
import { createTelegramLink } from "@/server/account";
import { json, route } from "@/server/http";
import { LIMITS, rateLimit } from "@/server/rate-limit";
import { requireUser } from "@/server/session";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  await rateLimit(LIMITS.telegramLinkUser, user.id);
  return json(await createTelegramLink(getDb(), user));
});
