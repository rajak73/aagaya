import { getDb } from "@aagaya/db";
import { AppError } from "@/server/errors";
import { json, parseId, route, type IdRouteContext } from "@/server/http";
import { getProductPage } from "@/server/products";

export const GET = route(async (_req, ctx: IdRouteContext) => {
  const page = await getProductPage(getDb(), parseId((await ctx.params).id));
  if (!page) throw new AppError("NOT_FOUND", "Product not found");
  return json(page);
});
