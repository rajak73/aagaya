import type { NextRequest } from "next/server";
import { createLogger, getEnv } from "@aagaya/shared";
import { verifyNotificationLinkSig } from "@aagaya/shared/signing";
import { clientKey, userAgent, type IdRouteContext } from "./http";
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
 *
 * With `signed`, the segment is "<id>.<sig>" (see @aagaya/shared/signing). A missing or wrong
 * signature goes home without touching the notification: enumerating ids must neither reveal
 * which product someone was alerted about nor fake clicks / mark notifications read.
 */
export function trackingRedirect(
  resolveTarget: (req: NextRequest, id: number, ctx: ClickContext) => Promise<string | null>,
  opts: { signed?: boolean } = {},
) {
  return async (req: NextRequest, ctx: IdRouteContext): Promise<Response> => {
    try {
      const match = /^(\d{1,15})(?:\.([A-Za-z0-9_-]{1,64}))?$/.exec((await ctx.params).id);
      const id = Number(match?.[1]);
      if (!match || id <= 0) return redirect("/");
      if (opts.signed && !(match[2] && verifyNotificationLinkSig(id, match[2], getEnv().SESSION_SECRET))) return redirect("/");
      const ua = userAgent(req);
      // Over the limit (e.g. id enumeration, or a busy carrier NAT): still redirect, just don't record.
      const record =
        req.method === "GET" &&
        !isBot(ua) &&
        (await rateLimit(LIMITS.redirectIp, clientKey(req), { failOpen: true }).then(
          () => true,
          () => false,
        ));
      const user = record ? await getRequestUser(req).catch(() => null) : null;
      const target = await resolveTarget(req, id, { userId: user?.id ?? null, userAgent: ua, record });
      return redirect(target ?? "/");
    } catch (err) {
      log.error("redirect failed", { err });
      return redirect("/");
    }
  };
}
