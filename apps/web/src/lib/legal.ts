/**
 * Who runs AaGaya and how to reach them. One place for the founder to edit before launch: the
 * footer, /privacy, /terms and the grievance section all read from here.
 */
export const LEGAL = {
  /** Trading / legal name shown in the policies. */
  company: "AaGaya",
  /** General contact (footer "Contact", support questions, deletion requests). */
  contactEmail: "hello@aagaya.in",
  /** Grievance Officer under the IT Rules 2021 / DPDP Act 2023. Replace with a named person before launch. */
  grievanceOfficer: { name: "Grievance Officer, AaGaya", email: "hello@aagaya.in" },
  /** Respond to grievances within this many days (IT Rules: acknowledge in 24h, resolve within 15 days). */
  grievanceResolutionDays: 15,
  /** City for jurisdiction in the terms. */
  jurisdiction: "India",
  /** Shown as "Last updated" on both policies (ISO date). */
  lastUpdated: "2026-10-31",
  /** The public website, as written in the policies. */
  website: "aagaya.in",
  /** Registered / postal address for notices. Empty = not shown. Fill in before launch. */
  address: "" as string,
  /** Acknowledge a grievance within this many hours. */
  grievanceAcknowledgeHours: 48,
  /** Minimum age to use AaGaya. */
  minimumAge: 18,
  /** Retention windows quoted in the privacy policy. */
  retention: {
    /** Server, security and rate-limit logs (IP address, user agent). */
    logsDays: 90,
    /** Waitlist entries are kept until launch + this many days (or until the person leaves). */
    waitlistAfterLaunchDays: 90,
    /** Deleted data disappears from backups within this many days. */
    backupsDays: 30,
  },
} as const;

/** "31 Oct 2026" for an ISO date (pinned to UTC so server and browser agree). */
export function formatLegalDate(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
}

/** "the courts at Bengaluru, India" or, while only the country is set, "the competent courts in India". */
export function courtsPhrase(): string {
  return LEGAL.jurisdiction.trim().toLowerCase() === "india" ? "the competent courts in India" : `the courts at ${LEGAL.jurisdiction}, India`;
}

export const mailto = (email: string, subject?: string) =>
  `mailto:${email}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`;
