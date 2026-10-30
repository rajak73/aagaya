import type { NextRequest } from "next/server";
import { getDb } from "@aagaya/db";
import { createLogger } from "@aagaya/shared";
import { confirmEmail, type ConfirmEmailOutcome } from "@/server/account";

const log = createLogger("web:email-confirm");

/**
 * The link in the confirmation email. Works without a session (it's often opened in a mail app's
 * browser) and always lands on settings with the outcome; the token never leaves this request.
 */
export async function GET(req: NextRequest): Promise<Response> {
  let outcome: ConfirmEmailOutcome = "invalid";
  try {
    outcome = await confirmEmail(getDb(), req.nextUrl.searchParams.get("token"));
  } catch (err) {
    log.error("email confirmation failed", { err });
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/dashboard/settings?email=${outcome}`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
