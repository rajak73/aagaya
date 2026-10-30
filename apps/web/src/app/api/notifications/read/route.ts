import { getDb } from "@aagaya/db";
import { MarkReadBody } from "@/lib/contracts";
import { json, readJson, route } from "@/server/http";
import { markRead } from "@/server/notifications";
import { requireUser } from "@/server/session";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const body = await readJson(req, MarkReadBody);
  return json({ ok: true as const, unreadCount: await markRead(getDb(), user, body) });
});
