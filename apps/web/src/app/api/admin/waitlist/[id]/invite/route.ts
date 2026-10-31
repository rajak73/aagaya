import { getDb } from "@aagaya/db";
import { json, parseId, route, type IdRouteContext } from "@/server/http";
import { requireAdmin } from "@/server/session";
import { inviteWaitlistEntry } from "@/server/waitlist";

/** Marks the entry invited (early access). Idempotent: the first invite time is kept. */
export const POST = route(async (req, ctx: IdRouteContext) => {
  await requireAdmin(req);
  await inviteWaitlistEntry(getDb(), parseId((await ctx.params).id));
  return json({ ok: true as const });
});
