import {
  and,
  count,
  desc,
  eq,
  ne,
  products,
  stores,
  telegramLinkTokens,
  users,
  variants,
  watches,
  type Database,
} from "@aagaya/db";
import { formatPaise, maskPhone } from "@aagaya/shared";
import { displayColor, displaySize, productName } from "../messages";
import type { TelegramCallbackQuery, TelegramMessage } from "./api";

export type BotButton = { text: string; url: string } | { text: string; callbackData: string };

export interface BotReply {
  text: string;
  /**
   * URL buttons (the bot drops them, and puts the link in the text, when the URL isn't public) and
   * callback buttons (shown side by side in one row).
   */
  buttons?: BotButton[];
}

/** Answer to a button tap: a short toast, and what the message with the buttons becomes. */
export interface CallbackReply {
  toast: string;
  edit: BotReply | null;
}

export interface CommandDeps {
  db: Database;
  appUrl: string;
}

// Telegram caps callback_data at 64 bytes, so link tokens must fit next to the prefix.
const CONFIRM_PREFIX = "link:";
const CANCEL_DATA = "link-cancel";
const TOKEN = /^[\w-]{1,59}$/;

export type LinkPreview =
  | { status: "confirm"; accountPhone: string | null; currentPhone: string | null; movesChat: boolean }
  | { status: "already_linked"; name: string | null }
  | { status: "invalid" | "expired" | "used" };

/**
 * What redeeming a t.me/<bot>?start=<token> link would do, without doing it. Linking only happens
 * after the user confirms (linkTelegram): a link someone else sent must not silently attach this
 * chat to their account, or move it off the user's own.
 */
export async function previewLink(db: Database, input: { token: string; chatId: string }): Promise<LinkPreview> {
  if (!TOKEN.test(input.token)) return { status: "invalid" };
  const [t] = await db.select().from(telegramLinkTokens).where(eq(telegramLinkTokens.token, input.token));
  if (!t) return { status: "invalid" };
  const [user] = await db
    .select({ phone: users.phone, name: users.name, telegramChatId: users.telegramChatId })
    .from(users)
    .where(eq(users.id, t.userId));
  if (!user) return { status: "invalid" };
  // Nothing would change (e.g. the update was re-delivered after the user confirmed).
  if (user.telegramChatId === input.chatId) return { status: "already_linked", name: user.name };
  if (t.usedAt) return { status: "used" };
  if (t.expiresAt.getTime() <= Date.now()) return { status: "expired" };
  const [current] = await db
    .select({ phone: users.phone })
    .from(users)
    .where(and(eq(users.telegramChatId, input.chatId), ne(users.id, t.userId)));
  return { status: "confirm", accountPhone: user.phone, currentPhone: current?.phone ?? null, movesChat: Boolean(current) };
}

export type LinkResult =
  | { status: "linked"; name: string | null }
  | { status: "already_linked"; name: string | null }
  | { status: "invalid" | "expired" | "used" };

/**
 * Redeem a confirmed link token: attach this chat to the token's user. The token is re-validated
 * (unexpired, unused) under a row lock. A Telegram account can only belong to one AaGaya account,
 * so it is moved off any previous one.
 */
export async function linkTelegram(
  db: Database,
  input: { token: string; chatId: string; username: string | null },
): Promise<LinkResult> {
  if (!TOKEN.test(input.token)) return { status: "invalid" };
  return db.transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(telegramLinkTokens)
      .where(eq(telegramLinkTokens.token, input.token))
      .for("update");
    if (!t) return { status: "invalid" } as const;
    const [user] = await tx
      .select({ name: users.name, telegramChatId: users.telegramChatId })
      .from(users)
      .where(eq(users.id, t.userId));
    if (!user) return { status: "invalid" } as const;
    if (t.usedAt) {
      // Telegram re-delivers updates after a crash; the same chat redeeming twice is fine.
      return user.telegramChatId === input.chatId
        ? ({ status: "already_linked", name: user.name } as const)
        : ({ status: "used" } as const);
    }
    if (t.expiresAt.getTime() <= Date.now()) return { status: "expired" } as const;

    await tx
      .update(users)
      .set({ telegramChatId: null, telegramUsername: null })
      .where(and(eq(users.telegramChatId, input.chatId), ne(users.id, t.userId)));
    await tx
      .update(users)
      .set({ telegramChatId: input.chatId, telegramUsername: input.username })
      .where(eq(users.id, t.userId));
    await tx.update(telegramLinkTokens).set({ usedAt: new Date() }).where(eq(telegramLinkTokens.token, input.token));
    return { status: "linked", name: user.name } as const;
  });
}

const HELP =
  "Here's what I can do:\n" +
  "/watches — sizes you're waiting for\n" +
  "/help — this message\n\n" +
  "Add new alerts on the AaGaya website: paste a Myntra, Ajio or sneaker-store link and pick your sizes.";

function notLinked(appUrl: string): BotReply {
  return {
    text:
      "Hi! 👋 I'm the AaGaya bot — I ping you the moment a sold-out size is back.\n\n" +
      "This chat isn't connected to an AaGaya account yet. Log in on the website, open your alert settings " +
      "and tap \"Connect Telegram\" — it brings you right back here.",
    buttons: [{ text: "Open AaGaya", url: appUrl }],
  };
}

const linked = (name: string | null): BotReply => ({
  text: `${name ? `Ho gaya, ${name}! ✅` : "Ho gaya! ✅"} Telegram is now connected to your AaGaya account. The moment a size you're watching is back, you'll hear it here first.\n\nSend /watches to see what you're tracking.`,
});

const expired = (appUrl: string): BotReply => ({
  text: "This connect link has expired. Open AaGaya and tap \"Connect Telegram\" again to get a fresh one.",
  buttons: [{ text: "Open AaGaya", url: appUrl }],
});

function confirmLink(p: Extract<LinkPreview, { status: "confirm" }>, token: string): BotReply {
  const account = p.accountPhone ? `the AaGaya account for ${maskPhone(p.accountPhone)}` : "an AaGaya account without a phone number";
  const moves = p.movesChat
    ? `\n\n⚠️ This chat already gets alerts for ${p.currentPhone ? `another AaGaya account (${maskPhone(p.currentPhone)})` : "another AaGaya account"}. Connecting moves it, and that account stops getting alerts here.`
    : "";
  return {
    text:
      `Connect this Telegram chat to ${account}?\n\nYou'll get that account's restock alerts here.${moves}\n\n` +
      "Only tap \"Yes, connect\" if you opened this link from your own AaGaya account.",
    buttons: [
      { text: "Yes, connect", callbackData: `${CONFIRM_PREFIX}${token}` },
      { text: "Cancel", callbackData: CANCEL_DATA },
    ],
  };
}

async function userByChat(db: Database, chatId: string) {
  const [u] = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.telegramChatId, chatId));
  return u ?? null;
}

async function listWatches(deps: CommandDeps, userId: string): Promise<BotReply> {
  const limit = 10;
  const rows = await deps.db
    .select({
      title: products.title,
      brand: products.brand,
      colorLabel: products.colorLabel,
      sizeLabel: variants.sizeLabel,
      variantColorLabel: variants.colorLabel,
      optionValues: variants.optionValues,
      storeName: stores.name,
      maxPricePaise: watches.maxPricePaise,
    })
    .from(watches)
    .innerJoin(products, eq(products.id, watches.productId))
    .innerJoin(variants, eq(variants.id, watches.variantId))
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(and(eq(watches.userId, userId), eq(watches.status, "active")))
    .orderBy(desc(watches.createdAt))
    .limit(limit);
  const dashboard = { text: "Open dashboard", url: `${deps.appUrl}/dashboard` };
  if (!rows.length) {
    return {
      text: "You're not watching any sizes right now. Paste a product link on AaGaya to start — we'll ping you here when it's back.",
      buttons: [dashboard],
    };
  }
  const [{ total } = { total: rows.length }] = await deps.db
    .select({ total: count() })
    .from(watches)
    .where(and(eq(watches.userId, userId), eq(watches.status, "active")));
  const lines = rows.map((r, i) => {
    const cap = r.maxPricePaise != null ? ` · under ${formatPaise(r.maxPricePaise)}` : "";
    const color = displayColor(r.colorLabel, { colorLabel: r.variantColorLabel, sizeLabel: r.sizeLabel, optionValues: r.optionValues });
    const name = productName({ productTitle: r.title, brand: r.brand, colorLabel: color });
    return `${i + 1}. ${name} — ${displaySize(r.sizeLabel)} · ${r.storeName}${cap}`;
  });
  const more = total > rows.length ? `\n…and ${total - rows.length} more on your dashboard.` : "";
  const noun = total === 1 ? "size" : "sizes";
  return {
    text: `You're watching ${total} ${noun} 👀\n\n${lines.join("\n")}${more}\n\nWe'll ping you here the moment one is back.`,
    buttons: [dashboard],
  };
}

/** Reply to one private-chat message, or null to ignore it. */
export async function handleMessage(deps: CommandDeps, msg: TelegramMessage): Promise<BotReply | null> {
  if (msg.chat.type !== "private" || !msg.text) return null;
  const chatId = String(msg.chat.id);
  const match = msg.text.trim().match(/^\/([a-z_]+)(?:@\w+)?(?:\s+(\S+))?/i);
  const command = match?.[1]?.toLowerCase();
  const arg = match?.[2];

  if (command === "start" && arg) {
    const preview = await previewLink(deps.db, { token: arg, chatId });
    switch (preview.status) {
      case "confirm":
        return confirmLink(preview, arg);
      case "already_linked":
        return linked(preview.name);
      case "expired":
      case "used":
        return expired(deps.appUrl);
      case "invalid":
        return notLinked(deps.appUrl);
    }
  }

  const user = await userByChat(deps.db, chatId);
  if (!user) return notLinked(deps.appUrl);
  if (command === "watches") return listWatches(deps, user.id);
  if (command === "start") {
    return { text: `Welcome back${user.name ? `, ${user.name}` : ""}! 👋 Your alerts are on.\n\n${HELP}` };
  }
  return { text: HELP };
}

/** Handle a tap on one of our inline buttons (private chats only), or null to ignore it. */
export async function handleCallback(deps: CommandDeps, cb: TelegramCallbackQuery): Promise<CallbackReply | null> {
  const chat = cb.message?.chat;
  if (!chat || chat.type !== "private" || !cb.data) return null;

  if (cb.data === CANCEL_DATA) {
    return { toast: "Cancelled", edit: { text: "Okay, not connected. Nothing changed on your AaGaya account." } };
  }
  if (cb.data.startsWith(CONFIRM_PREFIX)) {
    const res = await linkTelegram(deps.db, {
      token: cb.data.slice(CONFIRM_PREFIX.length),
      chatId: String(chat.id),
      username: cb.from.username ?? null,
    });
    switch (res.status) {
      case "linked":
      case "already_linked":
        return { toast: "Connected ✅", edit: linked(res.name) };
      case "expired":
      case "used":
        return { toast: "This link has expired", edit: expired(deps.appUrl) };
      case "invalid":
        return { toast: "This link isn't valid", edit: notLinked(deps.appUrl) };
    }
  }
  return null;
}
