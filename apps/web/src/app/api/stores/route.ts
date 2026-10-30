import { getDb } from "@aagaya/db";
import { json, route } from "@/server/http";
import { listSupportedStores } from "@/server/stats";

export const dynamic = "force-dynamic";

export const GET = route(async () => json({ stores: await listSupportedStores(getDb()) }));
