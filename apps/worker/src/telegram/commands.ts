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
import { formatPaise } from "@aagaya/shared";
import { displaySize, productName } from "../messages";
import type { TelegramMessage } from "./api";

export interface BotReply {
  text: string;
  /** URL buttons; the bot drops them (and puts the link in the text) when the URL isn't public. */
  buttons?: { text: string; url: string }[];
}

export interface CommandDeps {
  db: Database;
  appUrl: string;
}

export type LinkResult =
  | { status: "linked"; name: string | null }
  | { status: "already_linked"; name: string | null }
  | { status: "invalid" | "expired" | "used" };

/**
 * Redeem a t.me/<bot>?start=<token> link: attach this chat to the token's user. A Telegram
 * account can only belong to one AaGaya account, so it is moved off any previous one.
 */
export async function linkTelegram(
  db: Database,
  input: { token: string; chatId: string; username: string | null },
): Promise<LinkResult> {
  if (!/^[\w-]{1,64}$/.test(input.token)) return { status: "invalid" };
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
    return `${i + 1}. ${productName({ productTitle: r.title, brand: r.brand, colorLabel: r.colorLabel })} — ${displaySize(r.sizeLabel)} · ${r.storeName}${cap}`;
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
    const res = await linkTelegram(deps.db, { token: arg, chatId, username: msg.from?.username ?? null });
    switch (res.status) {
      case "linked":
      case "already_linked": {
        const hi = res.name ? `Ho gaya, ${res.name}! ✅` : "Ho gaya! ✅";
        return {
          text: `${hi} Telegram is now connected to your AaGaya account. The moment a size you're watching is back, you'll hear it here first.\n\nSend /watches to see what you're tracking.`,
        };
      }
      case "expired":
      case "used":
        return {
          text: "This connect link has expired. Open AaGaya and tap \"Connect Telegram\" again to get a fresh one.",
          buttons: [{ text: "Open AaGaya", url: deps.appUrl }],
        };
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
