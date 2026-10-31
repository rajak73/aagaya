import { UnrecoverableError } from "bullmq";
import { OTP_TTL_SEC, maskPhone, type Logger, type OtpJobData } from "@aagaya/shared";
import { ProviderError } from "../providers/types";
import type { WhatsAppClient } from "../providers/whatsapp";

export interface OtpDeps {
  /** Null when WhatsApp isn't configured: the code is logged instead (dev, or admins in production). */
  whatsapp: WhatsAppClient | null;
  production: boolean;
  /** ADMIN_PHONES (E.164). Pre-launch there is no WhatsApp, so admins read their code from this log. */
  adminPhones: ReadonlySet<string>;
  log: Logger;
}

export type OtpOutcome = "sent" | "logged" | "expired" | "undeliverable";

/**
 * Deliver a login code. Codes are short-lived, so a job that waited past the code's TTL is
 * dropped rather than sent. Permanent WhatsApp errors throw UnrecoverableError (no retries).
 */
export async function runOtp(deps: OtpDeps, job: { data: OtpJobData; timestamp: number }, now = Date.now()): Promise<OtpOutcome> {
  const { phone, code } = job.data;
  const { log } = deps;
  if (now - job.timestamp > OTP_TTL_SEC * 1000) {
    log.warn(`OTP for ${maskPhone(phone)} not sent: code expired while queued`);
    return "expired";
  }
  if (!/^\+\d{8,15}$/.test(phone) || !/^\d{4,8}$/.test(code)) {
    throw new UnrecoverableError(`invalid OTP job for ${maskPhone(phone)}`);
  }

  if (!deps.whatsapp) {
    if (deps.production) {
      if (deps.adminPhones.has(phone)) {
        log.warn(`admin login code for ${maskPhone(phone)}: ${code} (WhatsApp isn't configured, so it is only in this log)`);
        return "logged";
      }
      log.error(`OTP for ${maskPhone(phone)} not delivered: WhatsApp is not configured`);
      return "undeliverable";
    }
    log.info(`OTP for ${phone}: ${code}`);
    return "logged";
  }

  try {
    const id = await deps.whatsapp.sendOtp(phone, code);
    log.info(`OTP sent to ${maskPhone(phone)} via WhatsApp`, { providerMessageId: id });
    return "sent";
  } catch (err) {
    if (err instanceof ProviderError && err.permanent) {
      log.warn(`OTP for ${maskPhone(phone)} failed permanently: ${err.message}`);
      throw new UnrecoverableError(err.message);
    }
    log.warn(`OTP for ${maskPhone(phone)} failed, will retry: ${(err as Error).message}`);
    throw err;
  }
}
