import { isPublicUrl, renderTelegram } from "../messages";
import { TelegramApiError, type TelegramApi, type TelegramMessage } from "../telegram/api";
import {
  ProviderError,
  isTransientStatus,
  type ChannelProvider,
  type DeliveryResult,
  type OutgoingAlert,
} from "./types";

const GONE = /chat not found|bot was blocked|user is deactivated|bot was kicked|PEER_ID_INVALID/i;

/** 429s for this many different chats within the window mean the bot as a whole is over its limit. */
const BOT_LIMIT_CHATS = 3;
const BOT_LIMIT_WINDOW_MS = 5_000;

export function telegramError(err: unknown, throttleScope: "provider" | "recipient" = "provider"): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof TelegramApiError) {
    return new ProviderError(err.message, {
      permanent: !isTransientStatus(err.errorCode),
      status: err.errorCode,
      retryAfterMs: err.errorCode === 429 ? (err.retryAfterSec ?? 5) * 1000 : undefined,
      throttleScope: err.errorCode === 429 ? throttleScope : undefined,
      recipientGone: err.errorCode === 403 || (err.errorCode === 400 && GONE.test(err.description)),
    });
  }
  return new ProviderError(`telegram: ${(err as Error)?.message ?? String(err)}`, { permanent: false, cause: err });
}

/** sendPhoto with caption + inline "Buy now" button; falls back to sendMessage if Telegram rejects the photo. */
export class TelegramProvider implements ChannelProvider {
  readonly name = "telegram";
  private readonly recent429 = new Map<string, number>();

  constructor(private readonly api: TelegramApi) {}

  /**
   * A 429 doesn't say which limit was hit. The per-chat one (about a message a second) is what we
   * meet in practice, e.g. several watched sizes of one listing restocking at once, and it should
   * only delay that chat's message; the bot-wide limit (~30/s) sits above the queue's limiter. Only
   * when several different chats are throttled at once is the whole bot over its limit.
   */
  private throttleScope(chatId: string): "provider" | "recipient" {
    const now = Date.now();
    for (const [chat, at] of this.recent429) if (now - at > BOT_LIMIT_WINDOW_MS) this.recent429.delete(chat);
    this.recent429.set(chatId, now);
    return this.recent429.size >= BOT_LIMIT_CHATS ? "provider" : "recipient";
  }

  async send(alert: OutgoingAlert): Promise<DeliveryResult> {
    const chatId = alert.recipient.telegramChatId;
    if (!chatId) throw new ProviderError("telegram not linked", { permanent: true, code: "no_recipient" });
    // Telegram refuses inline buttons pointing at localhost; in dev the link goes into the text instead.
    const buttonUrl = isPublicUrl(alert.url) ? alert.url : null;
    const replyMarkup = buttonUrl ? { inline_keyboard: [[{ text: "Buy now 🛍️", url: buttonUrl }]] } : undefined;
    const photo = isPublicUrl(alert.imageUrl) && !/\.svg(\?|$)/i.test(alert.imageUrl) ? alert.imageUrl : null;

    try {
      let msg: TelegramMessage | undefined;
      if (photo) {
        try {
          msg = await this.api.call<TelegramMessage>("sendPhoto", {
            chat_id: chatId,
            photo,
            caption: renderTelegram(alert.copy, alert.url, { maxLength: 1024 }),
            parse_mode: "HTML",
            reply_markup: replyMarkup,
          });
        } catch (err) {
          // 400 on sendPhoto is usually "failed to get HTTP URL content" / wrong image type.
          if (!(err instanceof TelegramApiError && err.errorCode === 400 && !GONE.test(err.description))) throw err;
        }
      }
      msg ??= await this.api.sendMessage(chatId, renderTelegram(alert.copy, alert.url, { maxLength: 4096 }), {
        parse_mode: "HTML",
        reply_markup: replyMarkup,
        link_preview_options: { is_disabled: true },
      });
      return { provider: this.name, providerMessageId: String(msg.message_id) };
    } catch (err) {
      const throttled = err instanceof TelegramApiError && err.errorCode === 429;
      throw telegramError(err, throttled ? this.throttleScope(chatId) : "provider");
    }
  }
}
