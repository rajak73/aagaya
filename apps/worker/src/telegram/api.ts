import { requestJson } from "../providers/http";
import type { FetchFn } from "../providers/types";

export class TelegramApiError extends Error {
  constructor(
    readonly errorCode: number,
    readonly description: string,
    readonly retryAfterSec?: number,
  ) {
    super(`telegram ${errorCode}: ${description}`);
    this.name = "TelegramApiError";
  }
}

export interface TelegramUser {
  id: number;
  username?: string;
  first_name?: string;
}

export interface TelegramMessage {
  message_id: number;
  chat: { id: number; type: string; username?: string };
  from?: TelegramUser;
  text?: string;
}

/** A tap on an inline keyboard button with callback_data. */
export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  /** The message with the button; absent if it is too old. */
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

/** Thin Bot API client. The token is part of the URL, so it never goes into error messages. */
export class TelegramApi {
  constructor(
    private readonly token: string,
    private readonly fetchFn: FetchFn = fetch,
    private readonly baseUrl = "https://api.telegram.org",
  ) {}

  async call<T>(method: string, params: Record<string, unknown>, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<T> {
    const res = await requestJson(this.fetchFn, `${this.baseUrl}/bot${this.token}/${method}`, {
      body: params,
      timeoutMs: opts.timeoutMs,
      signal: opts.signal,
    });
    const body = res.json as {
      ok?: boolean;
      result?: T;
      error_code?: number;
      description?: string;
      parameters?: { retry_after?: number };
    } | null;
    if (body?.ok) return body.result as T;
    throw new TelegramApiError(
      body?.error_code ?? res.status,
      body?.description ?? `HTTP ${res.status}`,
      body?.parameters?.retry_after,
    );
  }

  sendMessage(chatId: string | number, text: string, extra: Record<string, unknown> = {}) {
    return this.call<TelegramMessage>("sendMessage", { chat_id: chatId, text, ...extra });
  }
}
