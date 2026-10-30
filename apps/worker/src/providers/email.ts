import type { EmailConfig } from "../config";
import { renderEmail } from "../messages";
import { requestJson } from "./http";
import {
  ProviderError,
  isTransientStatus,
  parseRetryAfter,
  type ChannelProvider,
  type DeliveryResult,
  type FetchFn,
  type OutgoingAlert,
} from "./types";

const RESEND_URL = "https://api.resend.com/emails";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Makes a retried request after a lost response a no-op on Resend's side (kept 24h). */
  idempotencyKey: string;
}

/** Resend HTTP API. */
export class ResendClient {
  constructor(
    private readonly cfg: EmailConfig,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  /** Returns Resend's email id. Throws a classified ProviderError. */
  async send(msg: EmailMessage): Promise<string | null> {
    const res = await requestJson(this.fetchFn, RESEND_URL, {
      headers: { authorization: `Bearer ${this.cfg.apiKey}`, "idempotency-key": msg.idempotencyKey },
      body: { from: this.cfg.from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text },
    });
    if (res.ok) return (res.json as { id?: string } | null)?.id ?? null;
    const e = res.json as { name?: string; message?: string } | null;
    // 409 = a request with the same idempotency key is still in flight.
    const transient = isTransientStatus(res.status) || res.status === 409;
    throw new ProviderError(`resend ${res.status}${e?.name ? ` ${e.name}` : ""}: ${e?.message ?? res.text.slice(0, 200)}`, {
      permanent: !transient,
      status: res.status,
      code: e?.name,
      retryAfterMs: res.status === 429 ? (parseRetryAfter(res.headers.get("retry-after")) ?? 1_000) : undefined,
    });
  }
}

export class ResendProvider implements ChannelProvider {
  readonly name = "resend";

  constructor(
    private readonly client: ResendClient,
    private readonly appUrl: string,
  ) {}

  async send(alert: OutgoingAlert): Promise<DeliveryResult> {
    const to = alert.recipient.email;
    if (!to) throw new ProviderError("user has no email", { permanent: true, code: "no_recipient" });
    const { subject, html, text } = renderEmail(alert.copy, { url: alert.url, imageUrl: alert.imageUrl, appUrl: this.appUrl });
    const id = await this.client.send({ to, subject, html, text, idempotencyKey: `notification-${alert.notificationId}` });
    return { provider: this.name, providerMessageId: id };
  }
}
