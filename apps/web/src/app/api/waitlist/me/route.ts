import { getDb } from "@aagaya/db";
import { WAITLIST_COOKIE } from "@aagaya/shared";
import { WaitlistSurveyBody } from "@/lib/contracts";
import { AppError } from "@/server/errors";
import { json, readJson, route } from "@/server/http";
import { LIMITS, rateLimit } from "@/server/rate-limit";
import { clearWaitlistCookie, waitlistEntryId } from "@/server/session";
import {
  deleteWaitlistEntry,
  EMAIL_MESSAGE,
  getWaitlistEntryDTO,
  JOIN_FIRST_MESSAGE,
  updateWaitlistEntry,
} from "@/server/waitlist";

/** GET /api/waitlist/me: the caller's own entry, or null. A stale or forged cookie is cleared. */
export const GET = route(async (req) => {
  const id = waitlistEntryId(req);
  const entry = id !== null ? await getWaitlistEntryDTO(getDb(), id) : null;
  const res = json({ entry });
  if (!entry && req.cookies.has(WAITLIST_COOKIE)) clearWaitlistCookie(res);
  return res;
});

/** PATCH /api/waitlist/me: survey answers / name / email. Needs the waitlist cookie. */
export const PATCH = route(async (req) => {
  const id = waitlistEntryId(req);
  if (id === null) throw new AppError("UNAUTHORIZED", JOIN_FIRST_MESSAGE);
  await rateLimit(LIMITS.waitlistUpdateEntry, String(id), { failOpen: true });
  const body = await readJson(req, WaitlistSurveyBody, { messages: { email: EMAIL_MESSAGE } });
  return json({ entry: await updateWaitlistEntry(getDb(), id, body) });
});

/** DELETE /api/waitlist/me: leave the waitlist. Needs the waitlist cookie; clears it. */
export const DELETE = route(async (req) => {
  const id = waitlistEntryId(req);
  if (id === null || !(await deleteWaitlistEntry(getDb(), id))) throw new AppError("UNAUTHORIZED", JOIN_FIRST_MESSAGE);
  const res = json({ ok: true as const });
  clearWaitlistCookie(res);
  return res;
});
