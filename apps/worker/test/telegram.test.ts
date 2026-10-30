import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, telegramLinkTokens, users, type DbHandle } from "@aagaya/db";
import type { FetchFn } from "../src/providers/types";
import { TelegramApi, type TelegramMessage, type TelegramUpdate } from "../src/telegram/api";
import { TelegramBot } from "../src/telegram/bot";
import { handleMessage } from "../src/telegram/commands";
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
  it("links the chat, marks the token used, and is idempotent for re-delivered updates", async () => {
    const userId = await createUser(h.db, { name: "Riya" });
    const t = await token(userId);
    const reply = await say(`/start ${t}`);
    expect(reply!.text).toMatch(/^Ho gaya, Riya! ✅ Telegram is now connected/);
    expect(await user(userId)).toMatchObject({ telegramChatId: "4242", telegramUsername: "riya_k" });
    const [row] = await h.db.select().from(telegramLinkTokens).where(eq(telegramLinkTokens.token, t));
    expect(row!.usedAt).toBeInstanceOf(Date);

    expect((await say(`/start ${t}`))!.text).toMatch(/^Ho gaya/); // same chat again: fine
    expect((await say(`/start ${t}`, 999))!.text).toMatch(/expired/); // someone else: no
    expect((await user(userId)).telegramChatId).toBe("4242");
  });

  it("rejects expired and unknown tokens", async () => {
    const userId = await createUser(h.db);
    const t = await token(userId, { expiresInSec: -1 });
    expect((await say(`/start ${t}`))!.text).toMatch(/expired/);
    expect((await say("/start not-a-real-token"))!.text).toMatch(/isn't connected to an AaGaya account/);
    expect((await user(userId)).telegramChatId).toBeNull();
  });

  it("moves the Telegram account off a previously linked AaGaya account", async () => {
    const old = await createUser(h.db, { telegramChatId: "4242" });
    const fresh = await createUser(h.db);
    await say(`/start ${await token(fresh)}`);
    expect((await user(old)).telegramChatId).toBeNull();
    expect((await user(fresh)).telegramChatId).toBe("4242");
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
    const state = { getUpdates: 0, sent: [] as { chat_id: number; text: string }[], offsets: [] as unknown[] };
    let delivered = false;
    const reply = (result: unknown) => new Response(JSON.stringify({ ok: true, result }), { status: 200 });
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      const method = String(input).split("/").pop();
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (method === "getUpdates") {
        state.getUpdates++;
        state.offsets.push(body.offset);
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
});
