import { getDb } from "@aagaya/db";
import { deleteSession } from "@/server/auth";
import { json, route } from "@/server/http";
import { clearSessionCookie, sessionToken } from "@/server/session";

export const POST = route(async (req) => {
  await deleteSession(getDb(), sessionToken(req));
  const res = json({ ok: true as const });
  clearSessionCookie(res);
  return res;
});
