import { UnrecoverableError } from "bullmq";
import { describe, expect, it } from "vitest";
import type { Database } from "@aagaya/db";
import { describeChannels } from "../src/config";
import { runEmailVerify } from "../src/jobs/email-verify";
import { runOtp } from "../src/jobs/otp";
import { buildProviders } from "../src/providers";
import { ResendClient, ResendProvider } from "../src/providers/email";
import { TelegramProvider } from "../src/providers/telegram";
import { ProviderError, type FetchFn, type OutgoingAlert } from "../src/providers/types";
import { WhatsAppClient, WhatsAppProvider } from "../src/providers/whatsapp";
import { TelegramApi } from "../src/telegram/api";
import { memoryLogger, testConfig } from "./helpers";

type Reply = { status: number; body?: unknown; headers?: Record<string, string> } | Error;

function mockFetch(...replies: Reply[]) {
  const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const r = replies.shift();
    if (!r) throw new Error("unexpected request");
    if (r instanceof Error) throw r;
    return new Response(r.body === undefined ? "" : JSON.stringify(r.body), { status: r.status, headers: r.headers });
  }) as FetchFn;
  return { fn, calls };
}

const alert = (over: Partial<OutgoingAlert> = {}): OutgoingAlert => ({
  notificationId: 42,
  channel: "whatsapp",
  recipient: { userId: "u1", phone: "+919876543210", email: "riya@x.test", telegramChatId: "777", name: "Riya" },
  copy: { title: "Aa gaya! UK 9 is back 🎉", body: "Gully Sole Court Classic Lo 'Masala' — UK 9 is back <now>." },
  url: "https://aagaya.in/r/n/42",
  imageUrl: "https://cdn.store.test/masala.jpg",
  ctx: {
    kind: "restock",
    productTitle: "Court Classic Lo 'Masala'",
    brand: "Gully Sole",
    colorLabel: "Turmeric / White",
    sizeLabel: "UK 9",
    storeName: "Myntra",
    pricePaise: 429_900,
    oldPricePaise: null,
    mrpPaise: 429_900,
    targetPricePaise: null,
  },
  tag: "aagaya-size-1",
  ...over,
});

async function failure(p: Promise<unknown>): Promise<ProviderError> {
  try {
    await p;
  } catch (err) {
    expect(err).toBeInstanceOf(ProviderError);
    return err as ProviderError;
  }
  throw new Error("expected a ProviderError");
}

const waCfg = { token: "WA_TOKEN", phoneNumberId: "PNID", restockTemplate: "restock_alert", otpTemplate: "login_otp", lang: "en" };
const graphError = (status: number, code: number, message = "err") => ({ status, body: { error: { message, code } } });

describe("WhatsApp Cloud API", () => {
  const provider = (f: FetchFn) => new WhatsAppProvider(new WhatsAppClient(waCfg, f), waCfg);

  it("sends the restock template with body params and the URL button", async () => {
    const m = mockFetch({ status: 200, body: { messages: [{ id: "wamid.ABC" }] } });
    const res = await provider(m.fn).send(alert());
    expect(res).toEqual({ provider: "whatsapp-cloud", providerMessageId: "wamid.ABC" });
    const [call] = m.calls;
    expect(call!.url).toBe("https://graph.facebook.com/v21.0/PNID/messages");
    expect(call!.headers.authorization).toBe("Bearer WA_TOKEN");
    expect(call!.body).toMatchObject({
      messaging_product: "whatsapp",
      to: "919876543210",
      type: "template",
      template: { name: "restock_alert", language: { code: "en" } },
    });
    const [body, button] = call!.body.template.components;
    expect(body.parameters.map((p: { text: string }) => p.text)).toEqual([
      "Gully Sole Court Classic Lo 'Masala' (Turmeric / White)",
      "UK 9",
      "is back in stock",
      "Myntra",
      "now ₹4,299",
    ]);
    expect(button).toEqual({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "42" }] });
  });

  it("passes the signed link suffix to the URL button", async () => {
    const m = mockFetch({ status: 200, body: { messages: [{ id: "wamid.SIG" }] } });
    await provider(m.fn).send(alert({ url: "https://aagaya.in/r/n/42.AbC_d-12xyz9876" }));
    const button = m.calls[0]!.body.template.components[1];
    expect(button.parameters).toEqual([{ type: "text", text: "42.AbC_d-12xyz9876" }]);
  });

  it.each([
    ["template missing (#132001)", graphError(400, 132001), { permanent: true }],
    ["invalid parameter (#100)", graphError(400, 100), { permanent: true }],
    ["expired token (#190)", graphError(401, 190), { permanent: true }],
    ["undeliverable (#131026)", graphError(400, 131026), { permanent: true, recipientGone: true }],
    ["throughput limit (#130429)", graphError(400, 130429), { permanent: false, retryAfterMs: 30_000 }],
    ["temporary error (#131000)", graphError(500, 131000), { permanent: false, retryAfterMs: undefined }],
    ["bare 503", { status: 503 }, { permanent: false }],
    ["network error", new TypeError("fetch failed"), { permanent: false, code: "network" }],
  ] as const)("%s", async (_name, reply, expected) => {
    const err = await failure(provider(mockFetch(reply as Reply).fn).send(alert()));
    expect(err).toMatchObject(expected);
  });
});

describe("Telegram Bot API", () => {
  const tg = (f: FetchFn) => new TelegramProvider(new TelegramApi("BOT", f));
  const ok = (id: number) => ({ status: 200, body: { ok: true, result: { message_id: id, chat: { id: 777, type: "private" } } } });
  const tgError = (code: number, description: string, retry_after?: number) => ({
    status: code,
    body: { ok: false, error_code: code, description, ...(retry_after ? { parameters: { retry_after } } : {}) },
  });

  it("sends a photo with an HTML caption and an inline Buy now button", async () => {
    const m = mockFetch(ok(5));
    expect(await tg(m.fn).send(alert({ channel: "telegram" }))).toEqual({ provider: "telegram", providerMessageId: "5" });
    expect(m.calls[0]!.url).toBe("https://api.telegram.org/botBOT/sendPhoto");
    expect(m.calls[0]!.body).toMatchObject({
      chat_id: "777",
      photo: "https://cdn.store.test/masala.jpg",
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "Buy now 🛍️", url: "https://aagaya.in/r/n/42" }]] },
    });
    expect(m.calls[0]!.body.caption).toContain("<b>Aa gaya! UK 9 is back 🎉</b>");
    expect(m.calls[0]!.body.caption).toContain("&lt;now&gt;"); // escaped
  });

  it("falls back to sendMessage when Telegram rejects the photo", async () => {
    const m = mockFetch(tgError(400, "Bad Request: wrong file identifier/HTTP URL specified"), ok(6));
    expect((await tg(m.fn).send(alert({ channel: "telegram" }))).providerMessageId).toBe("6");
    expect(m.calls.map((c) => c.url.split("/").pop())).toEqual(["sendPhoto", "sendMessage"]);
  });

  it("uses sendMessage for SVG images and puts a localhost link in the text instead of a button", async () => {
    const m = mockFetch(ok(7));
    await tg(m.fn).send(alert({ channel: "telegram", imageUrl: "http://localhost:3000/demo/x.svg", url: "http://localhost:3000/r/n/42" }));
    expect(m.calls[0]!.url).toMatch(/sendMessage$/);
    expect(m.calls[0]!.body.reply_markup).toBeUndefined();
    expect(m.calls[0]!.body.text).toContain("Buy now: http://localhost:3000/r/n/42");
  });

  it.each([
    ["bot blocked", tgError(403, "Forbidden: bot was blocked by the user"), { permanent: true, recipientGone: true }],
    ["chat not found", tgError(400, "Bad Request: chat not found"), { permanent: true, recipientGone: true }],
    ["flood control", tgError(429, "Too Many Requests: retry after 7", 7), { permanent: false, retryAfterMs: 7_000 }],
    ["server error", tgError(502, "Bad Gateway"), { permanent: false }],
  ] as const)("%s", async (_name, reply, expected) => {
    // No image, so the error comes straight from sendMessage.
    const err = await failure(tg(mockFetch(reply).fn).send(alert({ channel: "telegram", imageUrl: null })));
    expect(err).toMatchObject(expected);
  });
});

describe("Telegram throttling scope", () => {
  const flood = { status: 429, body: { ok: false, error_code: 429, description: "Too Many Requests: retry after 3", parameters: { retry_after: 3 } } };
  const to = (chat: string) => alert({ channel: "telegram", imageUrl: null, recipient: { ...alert().recipient, telegramChatId: chat } });

  it("a 429 for one chat only throttles that chat; several chats at once means the bot is over its limit", async () => {
    const m = mockFetch(flood, flood, flood, flood);
    const p = new TelegramProvider(new TelegramApi("BOT", m.fn));
    expect(await failure(p.send(to("1")))).toMatchObject({ retryAfterMs: 3_000, throttleScope: "recipient" });
    expect(await failure(p.send(to("1")))).toMatchObject({ throttleScope: "recipient" }); // same chat again
    expect(await failure(p.send(to("2")))).toMatchObject({ throttleScope: "recipient" });
    expect(await failure(p.send(to("3")))).toMatchObject({ retryAfterMs: 3_000, throttleScope: "provider" });
  });
});

describe("production providers", () => {
  it("never fall back to the dev outbox, and refuse without logging the recipient", async () => {
    const log = memoryLogger();
    const providers = buildProviders(testConfig({ production: true }), {} as Database, log);
    for (const p of Object.values(providers)) expect(p.name).not.toBe("dev");
    const err = await failure(providers.whatsapp.send(alert()));
    expect(err).toMatchObject({ permanent: true, code: "no_recipient", message: "whatsapp is not configured" });
    expect(log.lines.join("\n")).not.toContain("9876543210");
    // Development keeps the dev outbox.
    expect(buildProviders(testConfig(), {} as Database, memoryLogger()).whatsapp.name).toBe("dev");
    expect(describeChannels(testConfig({ production: true }))).toMatchObject({ whatsapp: "off", email: "off" });
    expect(describeChannels(testConfig())).toMatchObject({ whatsapp: "dev" });
  });
});

describe("Resend", () => {
  const resend = (f: FetchFn) => new ResendProvider(new ResendClient({ apiKey: "re_key", from: "AaGaya <alerts@aagaya.in>" }, f), "https://aagaya.in");

  it("sends HTML + text with an idempotency key per notification", async () => {
    const m = mockFetch({ status: 200, body: { id: "email_123" } });
    expect(await resend(m.fn).send(alert({ channel: "email" }))).toEqual({ provider: "resend", providerMessageId: "email_123" });
    const [c] = m.calls;
    expect(c!.url).toBe("https://api.resend.com/emails");
    expect(c!.headers["idempotency-key"]).toBe("notification-42");
    expect(c!.body).toMatchObject({ from: "AaGaya <alerts@aagaya.in>", to: ["riya@x.test"], subject: "Aa gaya! UK 9 is back 🎉" });
    expect(c!.body.html).toContain('href="https://aagaya.in/r/n/42"');
    expect(c!.body.text).toContain("Buy now: https://aagaya.in/r/n/42");
  });

  it.each([
    ["validation error", { status: 422, body: { name: "validation_error", message: "Invalid `to`" } }, { permanent: true }],
    ["bad key", { status: 401, body: { name: "missing_api_key", message: "no" } }, { permanent: true }],
    ["rate limited", { status: 429, body: { name: "rate_limit_exceeded" }, headers: { "retry-after": "2" } }, { permanent: false, retryAfterMs: 2_000 }],
    ["concurrent idempotent request", { status: 409, body: { name: "concurrent_idempotent_requests" } }, { permanent: false }],
    ["server error", { status: 500, body: { name: "internal_server_error" } }, { permanent: false }],
  ] as const)("%s", async (_name, reply, expected) => {
    expect(await failure(resend(mockFetch(reply).fn).send(alert({ channel: "email" })))).toMatchObject(expected);
  });
});

describe("email confirmation (email-verify queue)", () => {
  const data = { email: "riya.k@gmail.com", url: "https://aagaya.in/verify-email?t=tok.sig" };
  const cfg = { apiKey: "re_key", from: "AaGaya <alerts@aagaya.in>" };
  const deps = (over: Partial<Parameters<typeof runEmailVerify>[0]> = {}) => ({
    email: null,
    appUrl: "https://aagaya.in",
    production: false,
    log: memoryLogger(),
    ...over,
  });

  it("sends the confirmation link through Resend, once per link", async () => {
    const m = mockFetch({ status: 200, body: { id: "email_9" } }, { status: 200, body: { id: "email_9" } });
    const client = new ResendClient(cfg, m.fn);
    expect(await runEmailVerify(deps({ email: client, production: true }), data)).toBe("sent");
    await runEmailVerify(deps({ email: client, production: true }), data);
    const [c, again] = m.calls;
    expect(c!.body).toMatchObject({ from: cfg.from, to: ["riya.k@gmail.com"], subject: "Confirm your email for AaGaya alerts" });
    expect(c!.body.html).toContain(`href="${data.url}"`);
    expect(c!.body.text).toContain(data.url);
    expect(c!.headers["idempotency-key"]).toMatch(/^email-verify-[0-9a-f]{40}$/);
    expect(again!.headers["idempotency-key"]).toBe(c!.headers["idempotency-key"]);
  });

  it("logs the link in dev; in production without email it logs no address or link", async () => {
    const dev = memoryLogger();
    expect(await runEmailVerify(deps({ log: dev }), data)).toBe("logged");
    expect(dev.lines.some((l) => l.includes(data.url) && l.includes("riya.k@gmail.com"))).toBe(true);
    const prod = memoryLogger();
    expect(await runEmailVerify(deps({ log: prod, production: true }), data)).toBe("undeliverable");
    expect(prod.lines.join("\n")).not.toMatch(/riya\.k@|tok\.sig/);
  });

  it("refuses links to other sites and malformed jobs; permanent Resend errors don't retry", async () => {
    await expect(runEmailVerify(deps(), { ...data, url: "https://evil.example/verify" })).rejects.toBeInstanceOf(UnrecoverableError);
    await expect(runEmailVerify(deps(), { ...data, email: "not-an-email" })).rejects.toBeInstanceOf(UnrecoverableError);
    const bad = new ResendClient(cfg, mockFetch({ status: 422, body: { name: "validation_error", message: "Invalid `to`" } }).fn);
    await expect(runEmailVerify(deps({ email: bad }), data)).rejects.toBeInstanceOf(UnrecoverableError);
    const down = new ResendClient(cfg, mockFetch({ status: 503 }).fn);
    expect(await failure(runEmailVerify(deps({ email: down }), data))).toMatchObject({ permanent: false });
  });
});

describe("OTP", () => {
  const job = (age = 0) => ({ data: { phone: "+919876543210", code: "123456" }, timestamp: Date.now() - age });
  const NO_ADMINS = new Set<string>();

  it("in production without WhatsApp, logs only admins' codes (pre-launch founder login)", async () => {
    const log = memoryLogger();
    const admins = new Set(["+919876543210"]);
    expect(await runOtp({ whatsapp: null, production: true, adminPhones: admins, log }, job())).toBe("logged");
    expect(log.lines.some((l) => l.includes("admin login code") && l.includes("123456"))).toBe(true);
    const other = { data: { phone: "+919800000000", code: "654321" }, timestamp: Date.now() };
    expect(await runOtp({ whatsapp: null, production: true, adminPhones: admins, log }, other)).toBe("undeliverable");
    expect(log.lines.join("\n")).not.toContain("654321");
  });

  it("logs the code in dev when WhatsApp isn't configured", async () => {
    const log = memoryLogger();
    expect(await runOtp({ whatsapp: null, production: false, adminPhones: NO_ADMINS, log }, job())).toBe("logged");
    expect(log.lines.some((l) => l.includes("OTP for +919876543210: 123456"))).toBe(true);
  });

  it("never logs the code in production", async () => {
    const log = memoryLogger();
    expect(await runOtp({ whatsapp: null, production: true, adminPhones: NO_ADMINS, log }, job())).toBe("undeliverable");
    expect(log.lines.join("\n")).not.toContain("123456");
  });

  it("drops codes that expired while queued", async () => {
    expect(await runOtp({ whatsapp: null, production: false, adminPhones: NO_ADMINS, log: memoryLogger() }, job(10 * 60_000))).toBe("expired");
  });

  it("sends the authentication template with the code in body and copy-code button", async () => {
    const m = mockFetch({ status: 200, body: { messages: [{ id: "wamid.OTP" }] } });
    const res = await runOtp({ whatsapp: new WhatsAppClient(waCfg, m.fn), production: true, adminPhones: NO_ADMINS, log: memoryLogger() }, job());
    expect(res).toBe("sent");
    expect(m.calls[0]!.body.template).toEqual({
      name: "login_otp",
      language: { code: "en" },
      components: [
        { type: "body", parameters: [{ type: "text", text: "123456" }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "123456" }] },
      ],
    });
  });

  it("permanent WhatsApp errors are unrecoverable; transient ones are retried", async () => {
    const perm = mockFetch(graphError(400, 131030, "Recipient phone number not in allowed list"));
    await expect(
      runOtp({ whatsapp: new WhatsAppClient(waCfg, perm.fn), production: true, adminPhones: NO_ADMINS, log: memoryLogger() }, job()),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    const temp = mockFetch({ status: 503 });
    const err = await failure(runOtp({ whatsapp: new WhatsAppClient(waCfg, temp.fn), production: true, adminPhones: NO_ADMINS, log: memoryLogger() }, job()));
    expect(err.permanent).toBe(false);
  });
});
