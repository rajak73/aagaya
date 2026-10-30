import { getDb } from "@aagaya/db";
import { isProduction } from "@/server/config";
import { AppError } from "@/server/errors";
import { json, route } from "@/server/http";
import { listOutbox } from "@/server/notifications";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  if (isProduction()) throw new AppError("NOT_FOUND");
  return json({ items: await listOutbox(getDb()) });
});
