import { getDb } from "@aagaya/db";
import { PushSubscribeBody } from "@/lib/contracts";
import { subscribePush } from "@/server/account";
import { json, readJson, route, userAgent } from "@/server/http";
import { requireUser } from "@/server/session";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const body = await readJson(req, PushSubscribeBody);
  await subscribePush(getDb(), user, body, userAgent(req));
  return json({ ok: true as const });
});
