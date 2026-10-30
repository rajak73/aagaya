import type { Logger } from "@aagaya/shared";
import { devOutboxLine } from "../messages";
import { ProviderError, type ChannelProvider, type DeliveryResult, type OutgoingAlert } from "./types";

function recipientLabel(alert: OutgoingAlert): string {
  const r = alert.recipient;
  switch (alert.channel) {
    case "whatsapp":
      return r.phone ?? "(no phone)";
    case "telegram":
      return `telegram chat ${r.telegramChatId ?? "(unlinked)"}`;
    case "email":
      return r.email ?? "(no email)";
    case "webpush":
      return `browsers of user ${r.userId}`;
  }
}

/** Unconfigured channel in development: log the message and mark it sent with provider "dev" (shown on /dev/outbox). */
export class DevProvider implements ChannelProvider {
  readonly name = "dev";

  constructor(private readonly log: Logger) {}

  async send(alert: OutgoingAlert): Promise<DeliveryResult> {
    this.log.info(devOutboxLine(alert.channel, recipientLabel(alert), alert.copy, alert.url));
    return { provider: this.name, providerMessageId: null };
  }
}

/**
 * Production stand-in for an unconfigured channel: never pretends to deliver and logs nothing about
 * the recipient. Fan-out doesn't create rows for unconfigured channels in production, so this only
 * meets rows created before a channel was switched off; they are skipped.
 */
export class UnconfiguredProvider implements ChannelProvider {
  readonly name = "unconfigured";

  async send(alert: OutgoingAlert): Promise<DeliveryResult> {
    throw new ProviderError(`${alert.channel} is not configured`, { permanent: true, code: "no_recipient" });
  }
}
