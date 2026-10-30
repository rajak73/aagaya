import { getDb } from "@aagaya/db";
import { DemoUpdateBody } from "@/lib/contracts";
import { getDemoProduct, updateDemoProduct } from "@/server/demo-store";
import { AppError } from "@/server/errors";
import { clientKey, json, readJson, route, type IdRouteContext } from "@/server/http";
import { LIMITS, rateLimit } from "@/server/rate-limit";

export const GET = route(async (_req, ctx: IdRouteContext) => {
  const product = await getDemoProduct(getDb(), (await ctx.params).id);
  if (!product) throw new AppError("NOT_FOUND", "No such demo product");
  return json(product);
});

/** Public on purpose (it's the demo), so rate-limited per IP. */
export const PATCH = route(async (req, ctx: IdRouteContext) => {
  await rateLimit(LIMITS.demoPatchIp, clientKey(req));
  const body = await readJson(req, DemoUpdateBody);
  return json(await updateDemoProduct(getDb(), (await ctx.params).id, body));
});
