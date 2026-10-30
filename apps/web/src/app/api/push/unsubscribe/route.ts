import { getDb } from "@aagaya/db";
import { PushUnsubscribeBody } from "@/lib/contracts";
import { unsubscribePush } from "@/server/account";
import { json, readJson, route } from "@/server/http";
import { requireUser } from "@/server/session";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const body = await readJson(req, PushUnsubscribeBody);
  await unsubscribePush(getDb(), user, body.endpoint);
  return json({ ok: true as const });
});
