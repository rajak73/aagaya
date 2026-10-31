import { getDb } from "@aagaya/db";
import { UpdateMeBody } from "@/lib/contracts";
import { deleteAccount, updateMe } from "@/server/account";
import { json, readJson, route } from "@/server/http";
import { clearSessionCookie, getRequestUser, requireUser } from "@/server/session";

/** Never 401: logged-out visitors get { user: null }. */
export const GET = route(async (req) => json({ user: await getRequestUser(req) }));

export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  const body = await readJson(req, UpdateMeBody);
  return json(await updateMe(getDb(), user, body));
});

/** DELETE /api/me: deletes the account and all its data, and logs this browser out. */
export const DELETE = route(async (req) => {
  const user = await requireUser(req);
  await deleteAccount(getDb(), user.id);
  const res = json({ ok: true as const });
  clearSessionCookie(res);
  return res;
});
