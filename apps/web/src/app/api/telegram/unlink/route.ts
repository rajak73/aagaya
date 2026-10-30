import { getDb } from "@aagaya/db";
import { unlinkTelegram } from "@/server/account";
import { json, route } from "@/server/http";
import { requireUser } from "@/server/session";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  return json({ user: await unlinkTelegram(getDb(), user) });
});
