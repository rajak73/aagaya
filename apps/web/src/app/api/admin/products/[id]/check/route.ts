import { getDb } from "@aagaya/db";
import { requestManualCheck } from "@/server/admin";
import { json, parseId, route, type IdRouteContext } from "@/server/http";
import { requireAdmin } from "@/server/session";

export const POST = route(async (req, ctx: IdRouteContext) => {
  await requireAdmin(req);
  await requestManualCheck(getDb(), parseId((await ctx.params).id));
  return json({ ok: true as const });
});
