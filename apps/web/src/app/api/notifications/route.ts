import { getDb } from "@aagaya/db";
import { AppError } from "@/server/errors";
import { json, route } from "@/server/http";
import { listNotifications } from "@/server/notifications";
import { requireUser } from "@/server/session";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  const raw = req.nextUrl.searchParams.get("cursor");
  let cursor: number | null = null;
  if (raw !== null && raw !== "") {
    cursor = Number(raw);
    if (!Number.isSafeInteger(cursor) || cursor <= 0) throw new AppError("BAD_REQUEST", "Invalid cursor");
  }
  return json(await listNotifications(getDb(), user, cursor));
});
