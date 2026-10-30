import { setTimeout as sleep } from "node:timers/promises";
import type { Database } from "@aagaya/db";
import type { Logger } from "@aagaya/shared";
import type { Redis } from "ioredis";
import { RedisLock } from "../lock";
import { isPublicUrl } from "../messages";
import { TelegramApiError, type TelegramApi, type TelegramUpdate } from "./api";
import { handleCallback, handleMessage, type BotReply } from "./commands";

export interface TelegramBotOptions {
  db: Database;
  redis: Redis;
  api: TelegramApi;
  appUrl: string;
  /** Redis key prefix (the BullMQ prefix), so test runs don't fight over the real bot's lock. */
  keyPrefix: string;
  log: Logger;
  /** Long-poll timeout in seconds. */
  pollTimeoutSec?: number;
}

const LOCK_TTL_MS = 60_000;

/**
 * Long-polls getUpdates. Telegram allows a single poller per bot token, so only the process
 * holding the Redis lock polls; the others retry the lock every 15s and take over if the holder dies.
 */
export class TelegramBot {
  private readonly stopCtl = new AbortController();
  private loop: Promise<void> | undefined;
  private readonly lockKey: string;
  private readonly offsetKey: string;

  constructor(private readonly opts: TelegramBotOptions) {
    this.lockKey = `${opts.keyPrefix}:telegram-bot:lock`;
    this.offsetKey = `${opts.keyPrefix}:telegram-bot:offset`;
  }

  start(): void {
    this.loop ??= this.run().catch((err) => this.opts.log.error("telegram bot crashed", { err }));
  }

  async stop(): Promise<void> {
    this.stopCtl.abort();
    await this.loop;
  }

  private get stopped() {
    return this.stopCtl.signal.aborted;
  }

  private async run(): Promise<void> {
    const { log } = this.opts;
    const lock = new RedisLock(this.opts.redis, this.lockKey, LOCK_TTL_MS);
    while (!this.stopped) {
      const acquired = await lock.acquire().catch((err) => {
        log.warn("telegram bot: lock check failed", { err });
        return false;
      });
      if (!acquired) {
        await sleep(15_000, undefined, { signal: this.stopCtl.signal }).catch(() => {});
        continue;
      }

      log.info("telegram bot: polling for updates (this process holds the lock)");
      const lost = new AbortController();
      const renew = setInterval(() => {
        lock.renew().then(
          (ok) => {
            if (!ok) {
              log.warn("telegram bot: lost the polling lock; stepping down");
              lost.abort();
            }
          },
          () => lost.abort(),
        );
      }, LOCK_TTL_MS / 3);
      try {
        await this.registerCommands();
        await this.poll(AbortSignal.any([this.stopCtl.signal, lost.signal]));
      } finally {
        clearInterval(renew);
        await lock.release().catch(() => {});
      }
    }
  }

  private async poll(signal: AbortSignal): Promise<void> {
    const { api, redis, log } = this.opts;
    let offset = Number(await redis.get(this.offsetKey)) || undefined;
    let backoffMs = 1_000;
    const timeout = this.opts.pollTimeoutSec ?? 25;

    while (!signal.aborted) {
      let updates: TelegramUpdate[];
      try {
        updates = await api.call<TelegramUpdate[]>(
          "getUpdates",
          { offset, timeout, allowed_updates: ["message", "callback_query"] },
          { timeoutMs: (timeout + 10) * 1000, signal },
        );
        backoffMs = 1_000;
      } catch (err) {
        if (signal.aborted) return;
        if (err instanceof TelegramApiError && err.errorCode === 401) {
          log.error("telegram bot: token rejected (401); bot disabled until restart");
          this.stopCtl.abort();
          return;
        }
        if (err instanceof TelegramApiError && err.errorCode === 409) {
          // Another getUpdates consumer (other environment using this token) or a webhook is set.
          log.warn(`telegram bot: ${err.description}`);
          backoffMs = 30_000;
        } else {
          log.warn("telegram bot: getUpdates failed", { err: (err as Error).message });
        }
        await sleep(backoffMs, undefined, { signal }).catch(() => {});
        backoffMs = Math.min(backoffMs * 2, 60_000);
        continue;
      }

      for (const update of updates) {
        // Stopping, or another process took over: updates not yet confirmed (offset) go to the next poller.
        if (signal.aborted) return;
        await this.handle(update).catch((err) =>
          log.error("telegram bot: failed to handle update", { updateId: update.update_id, err }),
        );
        offset = update.update_id + 1;
        await redis.set(this.offsetKey, String(offset), "EX", 7 * 24 * 3600);
      }
    }
  }

  private async handle(update: TelegramUpdate): Promise<void> {
    const { api, log } = this.opts;
    const deps = { db: this.opts.db, appUrl: this.opts.appUrl };
    if (update.message) {
      const reply = await handleMessage(deps, update.message);
      if (reply) await api.sendMessage(update.message.chat.id, ...render(reply));
      return;
    }
    const cb = update.callback_query;
    if (!cb) return;
    const res = await handleCallback(deps, cb);
    // Always answer, or the tapped button keeps spinning.
    await api
      .call("answerCallbackQuery", { callback_query_id: cb.id, ...(res ? { text: res.toast } : {}) })
      .catch((err) => log.warn("telegram bot: answerCallbackQuery failed", { err: (err as Error).message }));
    if (res?.edit && cb.message) {
      const [text, extra] = render(res.edit);
      await api.call("editMessageText", { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text, ...extra });
    }
  }

  private async registerCommands(): Promise<void> {
    await this.opts.api
      .call("setMyCommands", {
        commands: [
          { command: "watches", description: "Sizes you're waiting for" },
          { command: "help", description: "What this bot does" },
        ],
      })
      .catch((err) => this.opts.log.warn("telegram bot: setMyCommands failed", { err: (err as Error).message }));
  }
}

/** Message text + options for a reply. Without buttons there is no reply_markup, so an edit removes them. */
function render(reply: BotReply): [string, Record<string, unknown>] {
  const buttons = reply.buttons ?? [];
  const links = buttons.flatMap((b) => ("url" in b ? [b] : []));
  const actions = buttons.flatMap((b) => ("callbackData" in b ? [{ text: b.text, callback_data: b.callbackData }] : []));
  // Telegram rejects inline buttons pointing at localhost; in dev those links go into the text.
  const inlineLinks = links.filter((b) => !isPublicUrl(b.url)).map((b) => `\n${b.text}: ${b.url}`);
  const rows = [...links.filter((b) => isPublicUrl(b.url)).map((b) => [{ text: b.text, url: b.url }]), ...(actions.length ? [actions] : [])];
  return [
    reply.text + (inlineLinks.length ? `\n${inlineLinks.join("")}` : ""),
    { link_preview_options: { is_disabled: true }, ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}) },
  ];
}
