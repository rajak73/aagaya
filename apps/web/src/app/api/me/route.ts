import { getDb } from "@aagaya/db";
import { UpdateMeBody } from "@/lib/contracts";
import { updateMe } from "@/server/account";
import { json, readJson, route } from "@/server/http";
import { getRequestUser, requireUser } from "@/server/session";

/** Never 401: logged-out visitors get { user: null }. */
export const GET = route(async (req) => json({ user: await getRequestUser(req) }));

export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  const body = await readJson(req, UpdateMeBody);
  return json({ user: await updateMe(getDb(), user, body) });
});
