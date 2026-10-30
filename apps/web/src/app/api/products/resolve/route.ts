import { ResolveBody } from "@/lib/contracts";
import { clientIp, json, readJson, route } from "@/server/http";
import { LIMITS, rateLimit } from "@/server/rate-limit";
import { resolveProduct } from "@/server/resolve";

export const POST = route(async (req) => {
  await rateLimit(LIMITS.resolveIp, clientIp(req));
  const body = await readJson(req, ResolveBody);
  return json({ product: await resolveProduct(body.url) });
});
