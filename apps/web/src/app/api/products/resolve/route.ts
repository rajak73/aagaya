import { ResolveBody } from "@/lib/contracts";
import { clientKey, json, readJson, route } from "@/server/http";
import { demoOnlyRequest } from "@/server/launch";
import { LIMITS, rateLimit } from "@/server/rate-limit";
import { resolveProduct } from "@/server/resolve";

export const POST = route(async (req) => {
  const visitor = clientKey(req);
  await rateLimit(LIMITS.resolveIp, visitor);
  const body = await readJson(req, ResolveBody);
  // Waitlist mode: non-admins get WAITLIST_ONLY for anything but the demo store.
  const demoOnly = await demoOnlyRequest(req);
  return json({ product: await resolveProduct(body.url, { visitor, demoOnly }) });
});
