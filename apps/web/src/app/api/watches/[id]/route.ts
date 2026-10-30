import { getDb } from "@aagaya/db";
import { UpdateWatchBody } from "@/lib/contracts";
import { json, parseId, readJson, route, type IdRouteContext } from "@/server/http";
import { requireUser } from "@/server/session";
import { deleteWatch, updateWatch } from "@/server/watches";

export const PATCH = route(async (req, ctx: IdRouteContext) => {
  const user = await requireUser(req);
  const id = parseId((await ctx.params).id);
  const body = await readJson(req, UpdateWatchBody);
  return json({ watch: await updateWatch(getDb(), user, id, body) });
});

export const DELETE = route(async (req, ctx: IdRouteContext) => {
  const user = await requireUser(req);
  await deleteWatch(getDb(), user, parseId((await ctx.params).id));
  return json({ ok: true as const });
});
