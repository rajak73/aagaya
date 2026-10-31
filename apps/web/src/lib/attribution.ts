"use client";

/**
 * Waitlist attribution: ?ref=<code> and utm_source / utm_medium / utm_campaign from the landing URL,
 * remembered in localStorage so they survive a browse through the demo store before joining.
 * Storage can be missing or throw (private mode, blocked site data): every access is guarded and
 * an in-memory copy covers this visit.
 */
const KEY = "aagaya:attribution";
const MAX = 100;

export interface Attribution {
  ref?: string;
  utm?: { source?: string; medium?: string; campaign?: string };
}

let memory: Attribution | null = null;
const listeners = new Set<() => void>();

/** For useSyncExternalStore: re-read after a capture. */
export function subscribeAttribution(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Referral code we'd send with a join, or null (stable primitive: safe as a store snapshot). */
export const referralSnapshot = (): string | null => readAttribution().ref ?? null;

const clean = (v: string | null) => {
  const t = v?.trim();
  return t ? t.slice(0, MAX) : undefined;
};

export function readAttribution(): Attribution {
  if (memory) return memory;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Attribution;
      if (parsed && typeof parsed === "object") memory = parsed;
    }
  } catch {
    // storage blocked or junk: fall through
  }
  return memory ?? {};
}

/** Call on landing: merges what the URL carries over what we remembered (a newer link wins). */
export function captureAttribution(search: string): Attribution {
  const q = new URLSearchParams(search);
  const ref = clean(q.get("ref"))?.slice(0, 32);
  const utm = { source: clean(q.get("utm_source")), medium: clean(q.get("utm_medium")), campaign: clean(q.get("utm_campaign")) };
  const hasUtm = Boolean(utm.source || utm.medium || utm.campaign);
  const prev = readAttribution();
  if (!ref && !hasUtm) return prev;
  const next: Attribution = { ref: ref ?? prev.ref, utm: hasUtm ? utm : prev.utm };
  memory = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // in-memory copy still applies for this visit
  }
  listeners.forEach((l) => l());
  return next;
}

/** JoinWaitlistBody fields (undefined ones dropped). */
export function attributionBody(): Pick<Attribution, "ref" | "utm"> {
  const a = readAttribution();
  const utm = a.utm && (a.utm.source || a.utm.medium || a.utm.campaign) ? a.utm : undefined;
  return { ...(a.ref ? { ref: a.ref } : {}), ...(utm ? { utm } : {}) };
}
