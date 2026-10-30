import { getDb } from "@aagaya/db";
import { trackingRedirect } from "@/server/redirect-route";
import { notificationClick } from "@/server/redirects";

export const GET = trackingRedirect((_req, id, ctx) => notificationClick(getDb(), id, ctx), { signed: true });
export const HEAD = GET;
