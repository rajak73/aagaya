import { getDb } from "@aagaya/db";
import { devToolsEnabled } from "@/server/config";
import { AppError } from "@/server/errors";
import { json, route } from "@/server/http";
import { listOutbox } from "@/server/notifications";

export const dynamic = "force-dynamic";

/** Every user's messages: only with dev tools on (never in production, see devToolsEnabled). */
export const GET = route(async () => {
  if (!devToolsEnabled()) throw new AppError("NOT_FOUND");
  return json({ items: await listOutbox(getDb()) });
});
