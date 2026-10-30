import { getDb } from "@aagaya/db";
import { CreateWatchesBody } from "@/lib/contracts";
import { json, readJson, route } from "@/server/http";
import { requireUser } from "@/server/session";
import { createWatches, listWatches } from "@/server/watches";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json({ watches: await listWatches(getDb(), user) });
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const body = await readJson(req, CreateWatchesBody);
  return json({ watches: await createWatches(getDb(), user, body) });
});
