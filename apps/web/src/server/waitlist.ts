import { randomInt } from "node:crypto";
import { extractUrls } from "@aagaya/stores";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  isNull,
  sql,
  waitlistEntries,
  type Database,
  type DbOrTx,
  type WaitlistEntry,
} from "@aagaya/db";
import {
  createLogger,
  getEnv,
  maskPhone,
  SOLD_OUT_FREQUENCIES,
  WAITLIST_REFERRAL_BONUS,
  WAITLIST_STORE_OPTIONS,
  WOULD_PAY_OPTIONS,
} from "@aagaya/shared";
import { signToken, verifyToken } from "@aagaya/shared/signing";
import type {
  AdminWaitlistDTO,
  JoinWaitlistBody,
  JoinWaitlistResponse,
  WaitlistMeDTO,
  WaitlistStatsDTO,
  WaitlistSurveyBody,
} from "@/lib/contracts";
import { normalizePhoneOrThrow } from "./auth";
import { normalizeHost } from "./catalog";
import { appUrl, waitlistGoal } from "./config";
import { asSoldOutFrequency, asWouldPay, iso, isSurveyDone, toWaitlistMeDTO } from "./dto";
import { AppError } from "./errors";
import { LIMITS, spendSharedBudget } from "./rate-limit";

/*
 * Pre-launch waitlist. No login: the visitor's own entry is identified by a signed cookie
 * (WAITLIST_COOKIE) holding its id. Position is derived, never stored:
 *   score = id - WAITLIST_REFERRAL_BONUS * referral_count, ranked ascending, ties by lower id.
 */

const log = createLogger("web:waitlist");

export const JOIN_FIRST_MESSAGE = "Join the waitlist first";
export const PHONE_MESSAGE = "Enter a valid 10-digit Indian mobile number";
export const EMAIL_MESSAGE = "Enter a valid email address";

// ---------------------------------------------------------------- cookie token

const TOKEN_PURPOSE = "waitlist";
export const WAITLIST_COOKIE_TTL_SEC = 365 * 86_400;

export const signWaitlistToken = (entryId: number) =>
  signToken(TOKEN_PURPOSE, { id: entryId }, WAITLIST_COOKIE_TTL_SEC, getEnv().SESSION_SECRET);

function readEntryToken(purpose: string, token: string | null | undefined): number | null {
  if (!token || token.length > 256) return null;
  const id = verifyToken<{ id?: unknown }>(purpose, token, getEnv().SESSION_SECRET)?.id;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Entry id from a waitlist cookie value, or null if it's missing, forged or expired. */
export const readWaitlistToken = (token: string | null | undefined) => readEntryToken(TOKEN_PURPOSE, token);

// The private link ("open your spot on another device") carries its own purpose, so a cookie value
// can't be replayed as a link or the other way round.
const CLAIM_PURPOSE = "waitlist-claim";
export const WAITLIST_CLAIM_TTL_SEC = 365 * 86_400;

export const signWaitlistClaimToken = (entryId: number) =>
  signToken(CLAIM_PURPOSE, { id: entryId }, WAITLIST_CLAIM_TTL_SEC, getEnv().SESSION_SECRET);

export const readWaitlistClaimToken = (token: string | null | undefined) => readEntryToken(CLAIM_PURPOSE, token);

export const waitlistPrivateUrl = (entryId: number) =>
  `${appUrl()}/api/waitlist/claim?k=${encodeURIComponent(signWaitlistClaimToken(entryId))}`;

// ---------------------------------------------------------------- referral codes

/** No 0/O or 1/I/L: codes get read aloud and retyped from screenshots. */
export const REFERRAL_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const REFERRAL_CODE_LENGTH = 8;
const REFERRAL_CODE_RE = new RegExp(`^[${REFERRAL_ALPHABET}]{${REFERRAL_CODE_LENGTH}}$`);
/** 31^8 codes: a collision is already unlikely; five in a row means something else is wrong. */
const CODE_ATTEMPTS = 5;

export function newReferralCode(): string {
  let code = "";
  for (let i = 0; i < REFERRAL_CODE_LENGTH; i++) code += REFERRAL_ALPHABET[randomInt(REFERRAL_ALPHABET.length)];
  return code;
}

// ---------------------------------------------------------------- position

/** (score, id) of a waitlist_entries row under `alias`, compared as a row value (lower ranks first). */
const rankKey = (alias: string) =>
  sql.raw(`(${alias}.id - ${WAITLIST_REFERRAL_BONUS} * ${alias}.referral_count, ${alias}.id)`);

// Spelled out: drizzle leaves columns unqualified in single-table selects, which would bind them to the subquery.
const positionOfRow = () =>
  sql<number>`((SELECT count(*) FROM waitlist_entries w WHERE ${rankKey("w")} < ${rankKey('"waitlist_entries"')}) + 1)::int`;
const basePositionOfRow = () =>
  sql<number>`((SELECT count(*) FROM waitlist_entries w WHERE w.id < "waitlist_entries".id) + 1)::int`;
const totalEntries = () => sql<number>`(SELECT count(*) FROM waitlist_entries)::int`;

/** Every entry's 1-based position, as a subquery to join on (admin lists, export). */
function rankedEntries(db: DbOrTx) {
  return db
    .select({
      id: waitlistEntries.id,
      position: sql<number>`(row_number() OVER (ORDER BY ${rankKey('"waitlist_entries"')}))::int`.as("position"),
    })
    .from(waitlistEntries)
    .as("ranked");
}

/** The visitor's view of one entry, with its position and the list size, in one query. */
export async function getWaitlistEntryDTO(db: DbOrTx, id: number): Promise<WaitlistMeDTO | null> {
  const [row] = await db
    .select({ entry: waitlistEntries, position: positionOfRow(), basePosition: basePositionOfRow(), total: totalEntries() })
    .from(waitlistEntries)
    .where(eq(waitlistEntries.id, id));
  if (!row) return null;
  return toWaitlistMeDTO(row.entry, {
    position: Number(row.position),
    basePosition: Number(row.basePosition),
    total: Number(row.total),
    privateUrl: waitlistPrivateUrl(id),
  });
}

export async function waitlistEntryExists(db: DbOrTx, id: number): Promise<boolean> {
  const [row] = await db.select({ id: waitlistEntries.id }).from(waitlistEntries).where(eq(waitlistEntries.id, id));
  return !!row;
}

/** Id of the entry for an E.164 phone, or null. */
export async function waitlistEntryIdForPhone(db: DbOrTx, phone: string): Promise<number | null> {
  const [row] = await db.select({ id: waitlistEntries.id }).from(waitlistEntries).where(eq(waitlistEntries.phone, phone));
  return row?.id ?? null;
}

// ---------------------------------------------------------------- join

const normalizeEmail = (e: string | null | undefined) => e?.trim().toLowerCase() || null;

const UTM_KEYS = ["source", "medium", "campaign"] as const;

function cleanUtm(utm: JoinWaitlistBody["utm"]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of UTM_KEYS) {
    const v = utm?.[k]?.trim();
    if (v) out[k] = v;
  }
  return out;
}

const MAX_WANTED_URL = 2000;

/**
 * The first link in pasted "what are you waiting for" text, from any store (unsupported ones are
 * demand signal), and its host without "www.". Text without a link is ignored.
 */
export function parseWantedUrl(text: string | null | undefined): { url: string; domain: string } | null {
  if (!text?.trim()) return null;
  for (const url of extractUrls(text)) {
    url.username = "";
    url.password = "";
    const domain = normalizeHost(url.hostname);
    if (domain && url.href.length <= MAX_WANTED_URL) return { url: url.href, domain };
  }
  return null;
}

/** Id of the entry owning a ?ref= code; unknown codes and the caller's own code are ignored. */
async function findReferrer(db: DbOrTx, ref: string | undefined, callerEntryId: number | null): Promise<number | null> {
  const code = ref?.trim().toUpperCase();
  if (!code || !REFERRAL_CODE_RE.test(code)) return null;
  const [row] = await db.select({ id: waitlistEntries.id }).from(waitlistEntries).where(eq(waitlistEntries.referralCode, code));
  if (!row || row.id === callerEntryId) return null;
  return row.id;
}

/** Shared sign-up ceiling (a scripted flood of fake numbers would ruin the validation data). */
const spendJoinBudget = (ip: string | null) =>
  spendSharedBudget(LIMITS.waitlistJoinGlobal, {
    message: "Lots of people are joining right now, try again in a minute",
    alert: "WAITLIST JOIN BUDGET EXHAUSTED: refusing all sign-ups for the rest of this window (possible scripted flood)",
    context: { ip },
  });

export interface JoinInput {
  body: JoinWaitlistBody;
  /** Entry id from the caller's waitlist cookie, if any. */
  cookieEntryId: number | null;
  userAgent: string | null;
  ip: string | null;
}

export interface JoinOutcome {
  response: JoinWaitlistResponse;
  /** Entry the waitlist cookie should be (re)set to; null leaves the caller's cookie alone. */
  cookieEntryId: number | null;
}

async function alreadyJoined(db: DbOrTx, id: number, cookieEntryId: number | null): Promise<JoinOutcome> {
  // Only the browser that owns the entry learns anything about it.
  if (cookieEntryId !== id) return { response: { status: "already_joined", entry: null }, cookieEntryId: null };
  return { response: { status: "already_joined", entry: await getWaitlistEntryDTO(db, id) }, cookieEntryId: id };
}

/**
 * POST /api/waitlist. Idempotent per phone. The per-client rate limit is applied by the route.
 * `newCode` is injectable so tests can force a referral-code collision.
 */
export async function joinWaitlist(
  db: Database,
  input: JoinInput,
  deps: { newCode?: () => string } = {},
): Promise<JoinOutcome> {
  const { body } = input;
  if (body.website?.trim()) {
    log.info("waitlist honeypot filled, pretending success", { ip: input.ip });
    return { response: { status: "joined", entry: null }, cookieEntryId: null };
  }
  const phone = normalizePhoneOrThrow(body.phone);
  await spendJoinBudget(input.ip);

  const existing = await waitlistEntryIdForPhone(db, phone);
  if (existing !== null) return alreadyJoined(db, existing, input.cookieEntryId);

  const referrerId = await findReferrer(db, body.ref, input.cookieEntryId);
  const utm = cleanUtm(body.utm);
  const utmSource = utm.source?.toLowerCase();
  const wanted = parseWantedUrl(body.wantedUrl);
  const values = {
    phone,
    name: body.name?.trim() || null,
    email: normalizeEmail(body.email),
    referredById: referrerId,
    // "referral" is reserved for real referrals so a utm_source can't inflate the referral share.
    source: referrerId !== null ? "referral" : utmSource && utmSource !== "referral" ? utmSource : "direct",
    utm,
    wantedUrl: wanted?.url ?? null,
    wantedDomain: wanted?.domain ?? null,
    userAgent: input.userAgent,
  };
  const newCode = deps.newCode ?? newReferralCode;

  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(waitlistEntries)
        .values({ ...values, referralCode: newCode() })
        .onConflictDoNothing()
        .returning({ id: waitlistEntries.id });
      if (!row) return null;
      if (referrerId !== null) {
        // Atomic increment: concurrent joins with the same code each count.
        await tx
          .update(waitlistEntries)
          .set({ referralCount: sql`${waitlistEntries.referralCount} + 1`, updatedAt: sql`now()` })
          .where(eq(waitlistEntries.id, referrerId));
      }
      return row.id;
    });
    if (id !== null) {
      statsCache = undefined;
      log.info("waitlist join", { id, source: values.source, referredById: referrerId, wantedDomain: values.wantedDomain });
      return { response: { status: "joined", entry: await getWaitlistEntryDTO(db, id) }, cookieEntryId: id };
    }
    // Nothing inserted: the phone joined in a concurrent request, or (rarely) the code was taken.
    const raced = await waitlistEntryIdForPhone(db, phone);
    if (raced !== null) return alreadyJoined(db, raced, input.cookieEntryId);
  }
  log.error("could not allocate a waitlist referral code", { attempts: CODE_ATTEMPTS });
  throw new AppError("INTERNAL", "Couldn't add you to the waitlist, please try again");
}

// ---------------------------------------------------------------- survey

const STORE_ORDER = new Map<string, number>(WAITLIST_STORE_OPTIONS.map((o, i) => [o.id, i]));

/** Deduped, in WAITLIST_STORE_OPTIONS order. */
const orderStores = (ids: string[]) =>
  [...new Set(ids)].filter((id) => STORE_ORDER.has(id)).sort((a, b) => STORE_ORDER.get(a)! - STORE_ORDER.get(b)!);

/**
 * PATCH /api/waitlist/me. Only the fields present in the body change; null clears name, email or
 * the wanted link. Text without a link leaves the wanted link as it was.
 */
export async function updateWaitlistEntry(db: DbOrTx, id: number, body: WaitlistSurveyBody): Promise<WaitlistMeDTO> {
  const wanted = body.wantedUrl === null ? null : parseWantedUrl(body.wantedUrl);
  const wantedChange =
    body.wantedUrl === null ? { wantedUrl: null, wantedDomain: null } : wanted ? { wantedUrl: wanted.url, wantedDomain: wanted.domain } : {};
  const [row] = await db
    .update(waitlistEntries)
    .set({
      ...(body.name !== undefined ? { name: body.name?.trim() || null } : {}),
      ...(body.email !== undefined ? { email: normalizeEmail(body.email) } : {}),
      ...(body.stores !== undefined ? { stores: orderStores(body.stores) } : {}),
      ...(body.soldOutFrequency !== undefined ? { soldOutFrequency: body.soldOutFrequency } : {}),
      ...(body.wouldPay !== undefined ? { wouldPay: body.wouldPay } : {}),
      ...wantedChange,
      updatedAt: sql`now()`,
    })
    .where(eq(waitlistEntries.id, id))
    .returning({ id: waitlistEntries.id });
  // A cookie for an entry that no longer exists is as good as no cookie.
  if (!row) throw new AppError("UNAUTHORIZED", JOIN_FIRST_MESSAGE);
  const dto = await getWaitlistEntryDTO(db, id);
  if (!dto) throw new AppError("UNAUTHORIZED", JOIN_FIRST_MESSAGE);
  return dto;
}

/**
 * DELETE /api/waitlist/me: leave the waitlist. A referrer loses the credit for this entry (never
 * below zero); entries this one referred keep their place (their link to it becomes null).
 * Returns false if the entry was already gone.
 */
export async function deleteWaitlistEntry(db: Database, id: number): Promise<boolean> {
  const deleted = await db.transaction(async (tx) => {
    const [row] = await tx
      .delete(waitlistEntries)
      .where(eq(waitlistEntries.id, id))
      .returning({ referredById: waitlistEntries.referredById });
    if (!row) return false;
    if (row.referredById !== null) {
      await tx
        .update(waitlistEntries)
        .set({ referralCount: sql`greatest(${waitlistEntries.referralCount} - 1, 0)`, updatedAt: sql`now()` })
        .where(eq(waitlistEntries.id, row.referredById));
    }
    return true;
  });
  if (deleted) {
    statsCache = undefined;
    log.info("waitlist entry deleted by its owner", { id });
  }
  return deleted;
}

// ---------------------------------------------------------------- public stats

const STATS_TTL_MS = 15_000;
let statsCache: { at: number; total: number } | undefined;

/** GET /api/waitlist/stats. The count is cached briefly per process (and dropped on a join here). */
export async function getWaitlistStats(db: DbOrTx, opts: { fresh?: boolean } = {}): Promise<WaitlistStatsDTO> {
  if (opts.fresh || !statsCache || Date.now() - statsCache.at >= STATS_TTL_MS) {
    const [row] = await db.select({ n: count() }).from(waitlistEntries);
    statsCache = { at: Date.now(), total: row?.n ?? 0 };
  }
  const total = statsCache.total;
  const goal = waitlistGoal();
  return { total, goal, foundingSpotsLeft: Math.max(0, goal - total) };
}

// ---------------------------------------------------------------- admin

const TZ = "Asia/Kolkata";
const DAILY_DAYS = 30;
const TOP_REFERRERS = 10;
const TOP_DOMAINS = 20;
const RECENT_LIMIT = 100;

/** Validation targets the founders agreed on (ratios are over people who answered that question). */
export const SCORECARD_TARGETS = { referralShare: 0.3, soldOutPain: 0.4, wouldPay: 0.2 } as const;

const num = (v: unknown) => Number(v ?? 0);
const ratio = (n: number, d: number) => (d > 0 ? n / d : 0);

/** GET /api/admin/waitlist: a handful of aggregate queries, run in parallel. */
export async function getAdminWaitlist(db: DbOrTx): Promise<AdminWaitlistDTO> {
  const goal = waitlistGoal();
  const ranked = rankedEntries(db);
  const [totalsRows, dailyRows, sourceRows, referrerRows, storeRows, answerRows, domainRows, recentRows] = await Promise.all([
    db.execute<Record<string, unknown>>(sql`
      SELECT
        count(*)::int AS total,
        count(*) FILTER (WHERE (created_at AT TIME ZONE ${TZ})::date = (now() AT TIME ZONE ${TZ})::date)::int AS today,
        count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS last7d,
        count(*) FILTER (WHERE source = 'referral')::int AS via_referral,
        count(*) FILTER (WHERE invited_at IS NOT NULL)::int AS invited,
        count(*) FILTER (
          WHERE jsonb_typeof(stores) = 'array' AND jsonb_array_length(stores) > 0
            AND sold_out_frequency IS NOT NULL AND would_pay IS NOT NULL
        )::int AS surveyed
      FROM waitlist_entries
    `),
    // IST calendar days, oldest first; days without sign-ups come from the series.
    db.execute<{ date: string; count: number }>(sql`
      WITH bounds AS (SELECT (now() AT TIME ZONE ${TZ})::date - ${DAILY_DAYS - 1}::int AS first_day,
                             (now() AT TIME ZONE ${TZ})::date AS last_day),
           days AS (SELECT generate_series(first_day::timestamp, last_day::timestamp, interval '1 day')::date AS d FROM bounds),
           counts AS (
             SELECT (w.created_at AT TIME ZONE ${TZ})::date AS d, count(*)::int AS n
             FROM waitlist_entries w, bounds
             WHERE w.created_at >= (bounds.first_day::timestamp AT TIME ZONE ${TZ})
             GROUP BY 1
           )
      SELECT to_char(days.d, 'YYYY-MM-DD') AS date, coalesce(counts.n, 0)::int AS count
      FROM days LEFT JOIN counts ON counts.d = days.d
      ORDER BY days.d
    `),
    db
      .select({ source: waitlistEntries.source, n: count() })
      .from(waitlistEntries)
      .groupBy(waitlistEntries.source)
      .orderBy(desc(count()), asc(waitlistEntries.source)),
    db
      .select({
        id: waitlistEntries.id,
        name: waitlistEntries.name,
        phone: waitlistEntries.phone,
        referralCount: waitlistEntries.referralCount,
      })
      .from(waitlistEntries)
      .where(gt(waitlistEntries.referralCount, 0))
      .orderBy(desc(waitlistEntries.referralCount), asc(waitlistEntries.id))
      .limit(TOP_REFERRERS),
    db.execute<{ store: string; n: number }>(sql`
      SELECT s.store, count(DISTINCT w.id)::int AS n
      FROM waitlist_entries w
      CROSS JOIN LATERAL jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(w.stores) = 'array' THEN w.stores ELSE '[]'::jsonb END
      ) AS s(store)
      GROUP BY s.store
    `),
    db.execute<{ question: string; answer: string; n: number }>(sql`
      SELECT 'sold_out_frequency' AS question, sold_out_frequency AS answer, count(*)::int AS n
      FROM waitlist_entries WHERE sold_out_frequency IS NOT NULL GROUP BY sold_out_frequency
      UNION ALL
      SELECT 'would_pay', would_pay, count(*)::int
      FROM waitlist_entries WHERE would_pay IS NOT NULL GROUP BY would_pay
    `),
    db
      .select({ domain: sql<string>`${waitlistEntries.wantedDomain}`, n: count() })
      .from(waitlistEntries)
      .where(sql`${waitlistEntries.wantedDomain} IS NOT NULL`)
      .groupBy(waitlistEntries.wantedDomain)
      .orderBy(desc(count()), asc(waitlistEntries.wantedDomain))
      .limit(TOP_DOMAINS),
    db
      .select({ entry: waitlistEntries, position: ranked.position })
      .from(waitlistEntries)
      .innerJoin(ranked, eq(ranked.id, waitlistEntries.id))
      .orderBy(desc(waitlistEntries.createdAt), desc(waitlistEntries.id))
      .limit(RECENT_LIMIT),
  ]);

  const t = totalsRows[0] ?? {};
  const total = num(t.total);
  const viaReferral = num(t.via_referral);

  const storeCounts = new Map(storeRows.map((r) => [String(r.store), num(r.n)]));
  // Most picked first; sort is stable, so ties (incl. all the zeros) keep the survey's option order.
  const stores = WAITLIST_STORE_OPTIONS.map((o) => ({
    store: o.id as string,
    label: o.label as string,
    supported: o.supported as boolean,
    count: storeCounts.get(o.id) ?? 0,
  })).sort((a, b) => b.count - a.count);

  const answers = (question: string) =>
    new Map(answerRows.filter((r) => r.question === question).map((r) => [String(r.answer), num(r.n)]));
  const freqCounts = answers("sold_out_frequency");
  const payCounts = answers("would_pay");
  const soldOutFrequency = SOLD_OUT_FREQUENCIES.map((value) => ({ value, count: freqCounts.get(value) ?? 0 }));
  const wouldPay = WOULD_PAY_OPTIONS.map((value) => ({ value, count: payCounts.get(value) ?? 0 }));
  const sum = (rows: { count: number }[]) => rows.reduce((s, r) => s + r.count, 0);
  const countOf = <V extends string>(rows: { value: V; count: number }[], ...values: V[]) =>
    sum(rows.filter((r) => values.includes(r.value)));

  const referralShare = ratio(viaReferral, total);
  const soldOutPain = ratio(countOf(soldOutFrequency, "often", "always"), sum(soldOutFrequency));
  const payShare = ratio(countOf(wouldPay, "yes"), sum(wouldPay));

  return {
    goal,
    totals: {
      total,
      today: num(t.today),
      last7d: num(t.last7d),
      viaReferral,
      invited: num(t.invited),
      surveyed: num(t.surveyed),
    },
    daily: dailyRows.map((r) => ({ date: String(r.date), count: num(r.count) })),
    sources: sourceRows.map((r) => ({ source: r.source, count: num(r.n) })),
    topReferrers: referrerRows.map((r) => ({
      id: r.id,
      name: r.name,
      phoneMasked: maskPhone(r.phone),
      referralCount: r.referralCount,
    })),
    stores,
    soldOutFrequency,
    wouldPay,
    wantedDomains: domainRows.map((r) => ({ domain: r.domain, count: num(r.n) })),
    scorecard: [
      { key: "signups", label: `Sign-ups (goal: ${goal})`, kind: "count", target: goal, actual: total, met: total >= goal },
      {
        key: "referralShare",
        label: "Joined through a friend's link",
        kind: "ratio",
        target: SCORECARD_TARGETS.referralShare,
        actual: referralShare,
        met: referralShare >= SCORECARD_TARGETS.referralShare,
      },
      {
        key: "soldOutPain",
        label: "Lose sizes to sell-outs often or always",
        kind: "ratio",
        target: SCORECARD_TARGETS.soldOutPain,
        actual: soldOutPain,
        met: soldOutPain >= SCORECARD_TARGETS.soldOutPain,
      },
      {
        key: "wouldPay",
        label: "Would pay ₹49/month for instant alerts",
        kind: "ratio",
        target: SCORECARD_TARGETS.wouldPay,
        actual: payShare,
        met: payShare >= SCORECARD_TARGETS.wouldPay,
      },
    ],
    recent: recentRows.map(({ entry: e, position }) => ({
      id: e.id,
      name: e.name,
      phoneMasked: maskPhone(e.phone),
      email: e.email,
      source: e.source,
      referralCount: e.referralCount,
      position: num(position),
      wantedUrl: e.wantedUrl,
      stores: e.stores,
      soldOutFrequency: asSoldOutFrequency(e.soldOutFrequency),
      wouldPay: asWouldPay(e.wouldPay),
      createdAt: e.createdAt.toISOString(),
      invitedAt: iso(e.invitedAt),
    })),
  };
}

/**
 * POST /api/admin/waitlist/:id/invite: early access to real stores for that number (see demoOnly),
 * from its next request once logged in. Idempotent: the first invite time is kept.
 */
export async function inviteWaitlistEntry(db: DbOrTx, id: number): Promise<void> {
  const [updated] = await db
    .update(waitlistEntries)
    .set({ invitedAt: sql`now()`, updatedAt: sql`now()` })
    .where(and(eq(waitlistEntries.id, id), isNull(waitlistEntries.invitedAt)))
    .returning({ id: waitlistEntries.id });
  if (updated) {
    log.info("waitlist entry invited", { id });
    return;
  }
  const [exists] = await db.select({ id: waitlistEntries.id }).from(waitlistEntries).where(eq(waitlistEntries.id, id));
  if (!exists) throw new AppError("NOT_FOUND", "Waitlist entry not found");
}

// ---------------------------------------------------------------- CSV export

const UTF8_BOM = "\uFEFF";

/** Leading characters a spreadsheet would treat as the start of a formula (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

/** One CSV cell: formula-looking text is neutralised with a leading quote, then RFC 4180 quoting. */
export function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (typeof value === "string" && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const toCsv = (rows: (string | number | boolean | null | undefined)[][]) =>
  rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

const CSV_HEADER = [
  "id",
  "position",
  "joined_at",
  "phone",
  "name",
  "email",
  "source",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "referral_code",
  "referred_by_id",
  "referral_count",
  "wanted_url",
  "wanted_domain",
  "stores",
  "sold_out_frequency",
  "would_pay",
  "survey_done",
  "invited_at",
  "user_agent",
];

function csvRow(e: WaitlistEntry, position: number) {
  return [
    e.id,
    position,
    e.createdAt.toISOString(),
    e.phone,
    e.name,
    e.email,
    e.source,
    e.utm.source,
    e.utm.medium,
    e.utm.campaign,
    e.referralCode,
    e.referredById,
    e.referralCount,
    e.wantedUrl,
    e.wantedDomain,
    e.stores.join(";"),
    e.soldOutFrequency,
    e.wouldPay,
    isSurveyDone(e) ? "yes" : "no",
    iso(e.invitedAt),
    e.userAgent,
  ];
}

/**
 * GET /api/admin/waitlist/export: every entry in join order, full phone numbers (the founder's own
 * export). Starts with a UTF-8 BOM so Excel reads names correctly.
 */
export async function exportWaitlistCsv(db: DbOrTx): Promise<string> {
  const ranked = rankedEntries(db);
  const rows = await db
    .select({ entry: waitlistEntries, position: ranked.position })
    .from(waitlistEntries)
    .innerJoin(ranked, eq(ranked.id, waitlistEntries.id))
    .orderBy(asc(waitlistEntries.id));
  return `${UTF8_BOM}${toCsv([CSV_HEADER, ...rows.map((r) => csvRow(r.entry, num(r.position)))])}`;
}
