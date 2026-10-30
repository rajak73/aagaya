import { getDb } from "@aagaya/db";
import { getAdminStats } from "@/server/admin";
import { json, route } from "@/server/http";
import { requireAdmin } from "@/server/session";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return json(await getAdminStats(getDb()));
});
