import type { Logger } from "@aagaya/shared";
import { devOutboxLine } from "../messages";
import type { ChannelProvider, DeliveryResult, OutgoingAlert } from "./types";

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

/** Unconfigured channel: log the message and mark it sent with provider "dev" (shown on /dev/outbox). */
export class DevProvider implements ChannelProvider {
  readonly name = "dev";

  constructor(private readonly log: Logger) {}

  async send(alert: OutgoingAlert): Promise<DeliveryResult> {
    this.log.info(devOutboxLine(alert.channel, recipientLabel(alert), alert.copy, alert.url));
    return { provider: this.name, providerMessageId: null };
  }
}
