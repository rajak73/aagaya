import { getDb } from "@aagaya/db";
import { json, route } from "@/server/http";
import { requireAdmin } from "@/server/session";
import { getAdminWaitlist } from "@/server/waitlist";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return json(await getAdminWaitlist(getDb()));
});
