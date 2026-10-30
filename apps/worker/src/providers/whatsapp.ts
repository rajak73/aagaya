import type { WhatsAppConfig } from "../config";
import { whatsappAlertParams } from "../messages";
import { requestJson, type HttpResponse } from "./http";
import {
  ProviderError,
  isTransientStatus,
  parseRetryAfter,
  type ChannelProvider,
  type DeliveryResult,
  type FetchFn,
  type OutgoingAlert,
} from "./types";

const GRAPH_URL = "https://graph.facebook.com/v21.0";

// Graph API error codes. Anything not listed here that comes back as a 4xx is permanent.
// https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
const THROTTLED = new Set([4, 17, 32, 613, 80007, 130429, 131048]);
const TEMPORARY = new Set([1, 2, 131000, 131016, 131056, 133004]);
const RECIPIENT_GONE = new Set([131026]);

export function whatsappError(res: HttpResponse): ProviderError {
  const e = (
    res.json as {
      error?: { message?: string; code?: number; error_data?: { details?: string } };
    } | null
  )?.error;
  const code = typeof e?.code === "number" ? e.code : undefined;
  const details = e?.error_data?.details ? ` (${e.error_data.details})` : "";
  const message = `whatsapp ${res.status}${code !== undefined ? ` #${code}` : ""}: ${e?.message ?? res.text.slice(0, 200)}${details}`;
  const throttled = (code !== undefined && THROTTLED.has(code)) || res.status === 429;
  const transient = throttled || (code !== undefined && TEMPORARY.has(code)) || isTransientStatus(res.status);
  return new ProviderError(message, {
    permanent: !transient,
    status: res.status,
    code: code !== undefined ? String(code) : undefined,
    retryAfterMs: throttled ? (parseRetryAfter(res.headers.get("retry-after")) ?? 30_000) : undefined,
    recipientGone: code !== undefined && RECIPIENT_GONE.has(code),
  });
}

/** Minimal WhatsApp Cloud API client: approved templates only (we never message inside a 24h session). */
export class WhatsAppClient {
  constructor(
    private readonly cfg: WhatsAppConfig,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  /** Returns the WhatsApp message id ("wamid..."). */
  async sendTemplate(toE164: string, template: string, components: unknown[]): Promise<string | null> {
    const res = await requestJson(this.fetchFn, `${GRAPH_URL}/${this.cfg.phoneNumberId}/messages`, {
      headers: { authorization: `Bearer ${this.cfg.token}` },
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: toE164.replace(/^\+/, ""),
        type: "template",
        template: { name: template, language: { code: this.cfg.lang }, components },
      },
    });
    if (!res.ok) throw whatsappError(res);
    return (res.json as { messages?: { id?: string }[] } | null)?.messages?.[0]?.id ?? null;
  }

  /** Authentication template with a copy-code button; the code goes in both the body and the button. */
  async sendOtp(toE164: string, code: string): Promise<string | null> {
    return this.sendTemplate(toE164, this.cfg.otpTemplate, [
      { type: "body", parameters: [{ type: "text", text: code }] },
      { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
    ]);
  }
}

export class WhatsAppProvider implements ChannelProvider {
  readonly name = "whatsapp-cloud";

  constructor(
    private readonly client: WhatsAppClient,
    private readonly cfg: WhatsAppConfig,
  ) {}

  async send(alert: OutgoingAlert): Promise<DeliveryResult> {
    if (!alert.recipient.phone) throw new ProviderError("user has no phone number", { permanent: true, code: "no_recipient" });
    if (!alert.ctx) throw new ProviderError("listing data missing for template", { permanent: true });
    const components = [
      { type: "body", parameters: whatsappAlertParams(alert.ctx).map((text) => ({ type: "text", text })) },
      // Dynamic URL button: the template's URL is `${APP_URL}/r/n/{{1}}`; the suffix is the signed "<id>.<sig>".
      { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: trackingSuffix(alert) }] },
    ];
    const id = await this.client.sendTemplate(alert.recipient.phone, this.cfg.restockTemplate, components);
    return { provider: this.name, providerMessageId: id };
  }
}

function trackingSuffix(alert: OutgoingAlert): string {
  return alert.url?.match(/\/r\/n\/([^/?#]+)$/)?.[1] ?? String(alert.notificationId);
}
