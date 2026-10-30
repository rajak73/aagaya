import { getDb } from "@aagaya/db";
import { trackingRedirect } from "@/server/redirect-route";
import { parseClickSource, productClick } from "@/server/redirects";

export const GET = trackingRedirect((req, id, ctx) =>
  productClick(getDb(), id, parseClickSource(req.nextUrl.searchParams.get("s")), ctx),
);
export const HEAD = GET;
