import { createHash } from "node:crypto";
import { UnrecoverableError } from "bullmq";
import type { EmailVerifyJobData, Logger } from "@aagaya/shared";
import { renderVerifyEmail } from "../messages";
import type { ResendClient } from "../providers/email";
import { ProviderError } from "../providers/types";

export interface EmailVerifyDeps {
  /** Null when email isn't configured: the link is logged instead (dev only). */
  email: ResendClient | null;
  appUrl: string;
  production: boolean;
  log: Logger;
}

export type EmailVerifyOutcome = "sent" | "logged" | "undeliverable";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "riya.k@gmail.com" -> "r•••@gmail.com", for logs. */
export const maskEmail = (email: string) => email.replace(/^(.)[^@]*@/, "$1•••@");

/** Only links to our own app are sent, so the queue can't be used to mail arbitrary URLs. */
function isAppLink(url: string, appUrl: string): boolean {
  try {
    return new URL(url).origin === new URL(appUrl).origin;
  } catch {
    return false;
  }
}

/**
 * Send the email-address confirmation link the web app produced. Permanent Resend errors throw
 * UnrecoverableError (no retries); transient ones throw for BullMQ to retry.
 */
export async function runEmailVerify(deps: EmailVerifyDeps, data: EmailVerifyJobData): Promise<EmailVerifyOutcome> {
  const { log } = deps;
  const email = String(data.email ?? "").trim();
  const url = String(data.url ?? "");
  if (!EMAIL.test(email) || !isAppLink(url, deps.appUrl)) {
    throw new UnrecoverableError(`invalid email-verify job for ${maskEmail(email)}`);
  }

  if (!deps.email) {
    if (deps.production) {
      log.error(`email confirmation for ${maskEmail(email)} not sent: email is not configured`);
      return "undeliverable";
    }
    log.info(`email confirmation link for ${email}: ${url}`);
    return "logged";
  }

  const { subject, html, text } = renderVerifyEmail({ url, appUrl: deps.appUrl });
  // One key per link: a retry after a lost response doesn't send a second copy.
  const idempotencyKey = `email-verify-${createHash("sha256").update(url).digest("hex").slice(0, 40)}`;
  try {
    const id = await deps.email.send({ to: email, subject, html, text, idempotencyKey });
    log.info(`email confirmation sent to ${maskEmail(email)}`, { providerMessageId: id });
    return "sent";
  } catch (err) {
    if (err instanceof ProviderError && err.permanent) {
      log.warn(`email confirmation for ${maskEmail(email)} failed permanently: ${err.message}`);
      throw new UnrecoverableError(err.message);
    }
    log.warn(`email confirmation for ${maskEmail(email)} failed, will retry: ${(err as Error).message}`);
    throw err;
  }
}
