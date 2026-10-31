import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getDb } from "@aagaya/db";
import { createLogger } from "@aagaya/shared";
import { clientKey } from "@/server/http";
import { LIMITS, rateLimit } from "@/server/rate-limit";
import { setWaitlistCookie } from "@/server/session";
import { readWaitlistClaimToken, waitlistEntryExists } from "@/server/waitlist";

const log = createLogger("web:waitlist-claim");

/** Fixed, relative targets only: nothing from the request ever ends up in Location. */
function redirect(location: "/waitlist" | "/waitlist?claim=invalid"): NextResponse {
  return new NextResponse(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}

/**
 * GET /api/waitlist/claim?k=<token>: an entry's private link (WaitlistMeDTO.privateUrl). Restores
 * the waitlist cookie on this device and lands on /waitlist; anything wrong lands on
 * /waitlist?claim=invalid.
 */
export async function GET(req: NextRequest): Promise<Response> {
  try {
    await rateLimit(LIMITS.waitlistClaimIp, clientKey(req), { failOpen: true });
    const id = readWaitlistClaimToken(req.nextUrl.searchParams.get("k"));
    // The entry must still exist (it may have left the list since the link was made).
    if (id === null || !(await waitlistEntryExists(getDb(), id))) return redirect("/waitlist?claim=invalid");
    const res = redirect("/waitlist");
    setWaitlistCookie(res, id);
    return res;
  } catch (err) {
    // RATE_LIMITED, or the DB being down: never a JSON error page for a link someone tapped.
    log.warn("waitlist claim refused", { err });
    return redirect("/waitlist?claim=invalid");
  }
}
