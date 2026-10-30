import { getDb } from "@aagaya/db";
import { json, route } from "@/server/http";
import { getPublicStats } from "@/server/stats";

export const dynamic = "force-dynamic";

export const GET = route(async () => json(await getPublicStats(getDb())));
