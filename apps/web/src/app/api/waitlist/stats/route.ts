import { getDb } from "@aagaya/db";
import { json, route } from "@/server/http";
import { getWaitlistStats } from "@/server/waitlist";

export const dynamic = "force-dynamic";

export const GET = route(async () => json(await getWaitlistStats(getDb())));
