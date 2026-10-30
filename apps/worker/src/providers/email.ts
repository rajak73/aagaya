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

/** Resend HTTP API. The idempotency key makes a retried job after a lost response a no-op on Resend's side. */
export class ResendProvider implements ChannelProvider {
  readonly name = "resend";

  constructor(
    private readonly cfg: EmailConfig,
    private readonly appUrl: string,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  async send(alert: OutgoingAlert): Promise<DeliveryResult> {
    const to = alert.recipient.email;
    if (!to) throw new ProviderError("user has no email", { permanent: true, code: "no_recipient" });
    const { subject, html, text } = renderEmail(alert.copy, { url: alert.url, imageUrl: alert.imageUrl, appUrl: this.appUrl });
    const res = await requestJson(this.fetchFn, RESEND_URL, {
      headers: { authorization: `Bearer ${this.cfg.apiKey}`, "idempotency-key": `notification-${alert.notificationId}` },
      body: { from: this.cfg.from, to: [to], subject, html, text },
    });
    if (res.ok) {
      return { provider: this.name, providerMessageId: (res.json as { id?: string } | null)?.id ?? null };
    }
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
