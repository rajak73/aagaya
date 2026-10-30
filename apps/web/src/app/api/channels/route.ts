import { json, route } from "@/server/http";
import { getChannelStatus } from "@/server/stats";

export const dynamic = "force-dynamic";

export const GET = route(async () => json(getChannelStatus()));
