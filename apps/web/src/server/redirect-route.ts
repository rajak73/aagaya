import type { NextRequest } from "next/server";
import { createLogger } from "@aagaya/shared";
import { clientIp, userAgent, type IdRouteContext } from "./http";
import { LIMITS, rateLimit } from "./rate-limit";
import { isBot, type ClickContext } from "./redirects";
import { getRequestUser } from "./session";

const log = createLogger("web:redirect");

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}

/**
 * Shared GET/HEAD handler for /r/n/:id and /r/p/:id. Always answers with a redirect: to the store
 * when `resolveTarget` finds one, else to "/". Never to a URL taken from the request.
 */
export function trackingRedirect(
  resolveTarget: (req: NextRequest, id: number, ctx: ClickContext) => Promise<string | null>,
) {
  return async (req: NextRequest, ctx: IdRouteContext): Promise<Response> => {
    try {
      const raw = (await ctx.params).id;
      if (!/^\d{1,15}$/.test(raw) || Number(raw) <= 0) return redirect("/");
      const ua = userAgent(req);
      // Over the limit (e.g. id enumeration, or a busy carrier NAT): still redirect, just don't record.
      const record =
        req.method === "GET" &&
        !isBot(ua) &&
        (await rateLimit(LIMITS.redirectIp, clientIp(req), { failOpen: true }).then(
          () => true,
          () => false,
        ));
      const user = record ? await getRequestUser(req).catch(() => null) : null;
      const target = await resolveTarget(req, Number(raw), { userId: user?.id ?? null, userAgent: ua, record });
      return redirect(target ?? "/");
    } catch (err) {
      log.error("redirect failed", { err });
      return redirect("/");
    }
  };
}
