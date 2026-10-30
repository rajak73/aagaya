import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applySnapshot, eq, telegramLinkTokens, users, variants, type DbHandle } from "@aagaya/db";
import type { FetchFn } from "../src/providers/types";
import { TelegramApi, type TelegramCallbackQuery, type TelegramMessage, type TelegramUpdate } from "../src/telegram/api";
import { TelegramBot } from "../src/telegram/bot";
import { handleCallback, handleMessage, type BotReply } from "../src/telegram/commands";
import {
  FakeStore,
  addWatches,
  clearPrefix,
  createListing,
  createStore,
  createUser,
  memoryLogger,
  resetDb,
  testDb,
  testRedis,
  uniquePrefix,
  waitFor,
} from "./helpers";

let h: DbHandle;
const redis = testRedis();
beforeAll(() => {
  h = testDb();
});
beforeEach(async () => resetDb(h.db));
afterAll(async () => {
  await redis.quit();
  await h.close();
});

const APP = "http://localhost:3000";
const msg = (text: string, chatId = 4242, type = "private"): TelegramMessage => ({
  message_id: 1,
  chat: { id: chatId, type },
  from: { id: chatId, username: "riya_k" },
  text,
});
const say = (text: string, chatId?: number, type?: string) => handleMessage({ db: h.db, appUrl: APP }, msg(text, chatId, type));
const tap = (data: string, chatId = 4242, username = "riya_k") =>
  handleCallback(
    { db: h.db, appUrl: APP },
    { id: "cb1", from: { id: chatId, username }, message: { message_id: 9, chat: { id: chatId, type: "private" } }, data } satisfies TelegramCallbackQuery,
  );
const callbackOf = (reply: BotReply | null, text: string) =>
  reply?.buttons?.flatMap((b) => ("callbackData" in b && b.text === text ? [b.callbackData] : []))[0];

async function token(userId: string, o: { expiresInSec?: number; used?: boolean } = {}) {
  const t = `tok_${Math.random().toString(36).slice(2, 12)}`;
  await h.db.insert(telegramLinkTokens).values({
    token: t,
    userId,
    expiresAt: new Date(Date.now() + (o.expiresInSec ?? 900) * 1000),
    usedAt: o.used ? new Date() : null,
  });
  return t;
}
const user = async (id: string) => (await h.db.select().from(users).where(eq(users.id, id)))[0]!;

describe("/start <token> account linking", () => {
  it("asks first, showing the target account's masked phone; links only on confirm", async () => {
    const userId = await createUser(h.db, { name: "Riya", phone: "+919876543210" });
    const t = await token(userId);
    const prompt = await say(`/start ${t}`);
    expect(prompt!.text).toMatch(/^Connect this Telegram chat to the AaGaya account for \+91 98•••••210\?/);
    expect(prompt!.text).not.toContain("already gets alerts");
    expect(prompt!.buttons).toEqual([
      { text: "Yes, connect", callbackData: `link:${t}` },
      { text: "Cancel", callbackData: "link-cancel" },
    ]);
    expect((await user(userId)).telegramChatId).toBeNull(); // nothing happens on /start alone

    const res = await tap(callbackOf(prompt, "Yes, connect")!);
    expect(res!.toast).toBe("Connected ✅");
    expect(res!.edit!.text).toMatch(/^Ho gaya, Riya! ✅ Telegram is now connected/);
    expect(await user(userId)).toMatchObject({ telegramChatId: "4242", telegramUsername: "riya_k" });
    const [row] = await h.db.select().from(telegramLinkTokens).where(eq(telegramLinkTokens.token, t));
    expect(row!.usedAt).toBeInstanceOf(Date);

    // Re-delivered updates from the same chat are fine; anyone else's are refused.
    expect((await tap(`link:${t}`))!.toast).toBe("Connected ✅");
    expect((await say(`/start ${t}`))!.text).toMatch(/^Ho gaya/);
    expect((await tap(`link:${t}`, 999))!.edit!.text).toMatch(/expired/);
    expect((await say(`/start ${t}`, 999))!.text).toMatch(/expired/);
    expect((await user(userId)).telegramChatId).toBe("4242");
  });

  it("warns when the chat is already linked to another account, and only moves it on confirm", async () => {
    const old = await createUser(h.db, { telegramChatId: "4242", phone: "+917012345678" });
    const fresh = await createUser(h.db, { phone: "+919876543210" });
    const t = await token(fresh);
    const prompt = await say(`/start ${t}`);
    expect(prompt!.text).toContain("+91 98•••••210");
    expect(prompt!.text).toContain("⚠️ This chat already gets alerts for another AaGaya account (+91 70•••••678)");
    expect((await user(old)).telegramChatId).toBe("4242");

    await tap(callbackOf(prompt, "Yes, connect")!);
    expect((await user(old)).telegramChatId).toBeNull();
    expect((await user(fresh)).telegramChatId).toBe("4242");
  });

  it("Cancel links nothing and leaves the token usable", async () => {
    const userId = await createUser(h.db);
    const t = await token(userId);
    const res = await tap(callbackOf(await say(`/start ${t}`), "Cancel")!);
    expect(res).toMatchObject({ toast: "Cancelled", edit: { text: expect.stringMatching(/not connected/) } });
    expect((await user(userId)).telegramChatId).toBeNull();
    const [row] = await h.db.select().from(telegramLinkTokens).where(eq(telegramLinkTokens.token, t));
    expect(row!.usedAt).toBeNull();
  });

  it("re-validates the token on confirm (expired or unknown since the prompt)", async () => {
    const userId = await createUser(h.db);
    const t = await token(userId);
    const prompt = await say(`/start ${t}`);
    await h.db.update(telegramLinkTokens).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(telegramLinkTokens.token, t));
    expect(await tap(callbackOf(prompt, "Yes, connect")!)).toMatchObject({ toast: "This link has expired" });
    expect(await tap("link:no-such-token")).toMatchObject({ toast: "This link isn't valid" });
    expect((await user(userId)).telegramChatId).toBeNull();
  });

  it("rejects expired and unknown tokens up front; ignores taps outside private chats", async () => {
    const userId = await createUser(h.db);
    const t = await token(userId, { expiresInSec: -1 });
    expect((await say(`/start ${t}`))!.text).toMatch(/expired/);
    expect((await say("/start not-a-real-token"))!.text).toMatch(/isn't connected to an AaGaya account/);
    const fresh = await token(userId);
    const inGroup = await handleCallback(
      { db: h.db, appUrl: APP },
      { id: "cb", from: { id: 1 }, message: { message_id: 1, chat: { id: -100, type: "group" } }, data: `link:${fresh}` },
    );
    expect(inGroup).toBeNull();
    expect((await user(userId)).telegramChatId).toBeNull();
  });
});

describe("commands", () => {
  it("/watches lists active watches; unlinked chats get a pointer to the website", async () => {
    expect((await say("/watches"))!.text).toMatch(/isn't connected/);

    const fake = new FakeStore();
    const store = await createStore(h.db, "myntra", { name: "Myntra" });
    const l = await createListing(h.db, store, fake, "masala", [
      { label: "UK 8", inStock: false },
      { label: "UK 9", inStock: false },
    ]);
    const userId = await createUser(h.db, { telegramChatId: "4242" });
    await addWatches(h.db, [
      { userId, productId: l.productId, variantId: l.sizeIds["UK 8"]! },
      { userId, productId: l.productId, variantId: l.sizeIds["UK 9"]!, maxPricePaise: 400_000 },
    ]);
    const reply = await say("/watches");
    expect(reply!.text).toContain("You're watching 2 sizes 👀");
    expect(reply!.text).toContain("Gully Sole Court Classic Lo 'Masala' (Turmeric / White) — UK 9 · Myntra · under ₹4,000");
    expect(reply!.buttons).toEqual([{ text: "Open dashboard", url: `${APP}/dashboard` }]);
  });

  it("/watches names the colour of each watched size on a multi-colour listing", async () => {
    const store = await createStore(h.db, "shopify", { name: "Nobero" });
    const size = (id: string, color: string, sortOrder: number) => ({
      externalId: id,
      sizeLabel: "M",
      colorLabel: color,
      optionValues: { Color: color, Size: "M" },
      inStock: false,
      sortOrder,
    });
    const { productId } = await applySnapshot(h.db, {
      storeId: store.id,
      adapter: "shopify",
      snapshot: {
        externalId: "classic-hoodie",
        canonicalUrl: "https://nobero.com/products/classic-hoodie",
        title: "Nobero Classic Hoodie",
        brand: "Nobero",
        colorLabel: null,
        currency: "INR",
        variants: [size("1", "Almond Buff", 0), size("2", "Navy Blue", 1)],
        fetchedAt: new Date(),
      },
    });
    const vs = await h.db.select().from(variants).where(eq(variants.productId, productId));
    const userId = await createUser(h.db, { telegramChatId: "4242" });
    await addWatches(h.db, vs.map((v) => ({ userId, productId, variantId: v.id })));
    const text = (await say("/watches"))!.text;
    expect(text).toContain("Nobero Classic Hoodie (Almond Buff) — Size M · Nobero");
    expect(text).toContain("Nobero Classic Hoodie (Navy Blue) — Size M · Nobero");
  });

  it("/help, plain text and /start for linked users; group chats are ignored", async () => {
    await createUser(h.db, { telegramChatId: "4242", name: "Riya" });
    expect((await say("/help"))!.text).toContain("/watches");
    expect((await say("hello?"))!.text).toContain("/watches");
    expect((await say("/start"))!.text).toMatch(/^Welcome back, Riya!/);
    expect(await say("/watches", 4242, "group")).toBeNull();
  });
});

describe("TelegramBot polling", () => {
  function fakeTelegram(updates: TelegramUpdate[]) {
    const state = {
      getUpdates: 0,
      sent: [] as { chat_id: number; text: string; reply_markup?: { inline_keyboard: { text: string; callback_data?: string }[][] } }[],
      offsets: [] as unknown[],
      allowedUpdates: [] as unknown[],
      calls: [] as { method: string; body: Record<string, unknown> }[],
    };
    let delivered = false;
    const reply = (result: unknown) => new Response(JSON.stringify({ ok: true, result }), { status: 200 });
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      const method = String(input).split("/").pop();
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (method !== "getUpdates") state.calls.push({ method: method!, body });
      if (method === "getUpdates") {
        state.getUpdates++;
        state.offsets.push(body.offset);
        state.allowedUpdates = body.allowed_updates;
        if (!delivered) {
          delivered = true;
          return reply(updates);
        }
        await sleep(30, undefined, { signal: init?.signal ?? undefined });
        return reply([]);
      }
      if (method === "sendMessage") state.sent.push(body);
      return reply(method === "sendMessage" ? { message_id: 1, chat: { id: body.chat_id, type: "private" } } : true);
    }) as FetchFn;
    return { state, fetchFn };
  }

  it("only the lock holder polls; replies are sent and the offset is persisted", async () => {
    const prefix = uniquePrefix("tg");
    await createUser(h.db, { telegramChatId: "4242" });
    const a = fakeTelegram([{ update_id: 100, message: msg("/help") }]);
    const b = fakeTelegram([]);
    const mk = (f: FetchFn) =>
      new TelegramBot({ db: h.db, redis, api: new TelegramApi("T", f), appUrl: APP, keyPrefix: prefix, log: memoryLogger(), pollTimeoutSec: 1 });
    const bot1 = mk(a.fetchFn);
    const bot2 = mk(b.fetchFn);
    bot1.start();
    await waitFor(() => a.state.sent.length === 1, 5_000, "bot reply");
    bot2.start();
    try {
      await waitFor(() => a.state.getUpdates > 3, 5_000, "continued polling");
      expect(b.state.getUpdates).toBe(0);
      expect(a.state.sent[0]).toMatchObject({ chat_id: 4242 });
      expect(a.state.sent[0]!.text).toContain("/watches");
      expect(a.state.offsets.slice(0, 2)).toEqual([undefined, 101]);
      expect(await redis.get(`${prefix}:telegram-bot:offset`)).toBe("101");
    } finally {
      await bot1.stop();
      await bot2.stop();
      await clearPrefix(redis, prefix);
    }
    expect(await redis.get(`${prefix}:telegram-bot:lock`)).toBeNull();
  });

  it("delivers callback queries: answers the tap and edits the prompt into the result", async () => {
    const prefix = uniquePrefix("tg-cb");
    const userId = await createUser(h.db, { name: "Riya", phone: "+919876543210" });
    const t = await token(userId);
    const tg = fakeTelegram([
      { update_id: 200, message: msg(`/start ${t}`) },
      {
        update_id: 201,
        callback_query: { id: "q1", from: { id: 4242, username: "riya_k" }, message: { message_id: 77, chat: { id: 4242, type: "private" } }, data: `link:${t}` },
      },
    ]);
    const bot = new TelegramBot({ db: h.db, redis, api: new TelegramApi("T", tg.fetchFn), appUrl: APP, keyPrefix: prefix, log: memoryLogger(), pollTimeoutSec: 1 });
    bot.start();
    try {
      await waitFor(() => tg.state.calls.some((c) => c.method === "editMessageText"), 5_000, "edited prompt");
      expect(tg.state.allowedUpdates).toEqual(["message", "callback_query"]);
      const prompt = tg.state.sent[0]!;
      expect(prompt.text).toContain("+91 98•••••210");
      expect(prompt.reply_markup!.inline_keyboard).toEqual([
        [
          { text: "Yes, connect", callback_data: `link:${t}` },
          { text: "Cancel", callback_data: "link-cancel" },
        ],
      ]);
      expect(tg.state.calls.find((c) => c.method === "answerCallbackQuery")!.body).toEqual({ callback_query_id: "q1", text: "Connected ✅" });
      const edit = tg.state.calls.find((c) => c.method === "editMessageText")!.body;
      expect(edit).toMatchObject({ chat_id: 4242, message_id: 77, text: expect.stringMatching(/^Ho gaya, Riya!/) });
      expect(edit.reply_markup).toBeUndefined(); // buttons removed
      expect((await user(userId)).telegramChatId).toBe("4242");
      expect(await redis.get(`${prefix}:telegram-bot:offset`)).toBe("202");
    } finally {
      await bot.stop();
      await clearPrefix(redis, prefix);
    }
  });
});
