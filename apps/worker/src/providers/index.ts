import type { Database } from "@aagaya/db";
import type { Logger } from "@aagaya/shared";
import type { WorkerConfig } from "../config";
import type { SendChannel } from "../queues";
import { TelegramApi } from "../telegram/api";
import { DevProvider } from "./dev";
import type { ChannelProvider } from "./types";
import { ResendProvider } from "./email";
import { TelegramProvider } from "./telegram";
import { WebPushProvider } from "./webpush";
import { WhatsAppClient, WhatsAppProvider } from "./whatsapp";

export * from "./types";

/** Real provider for every configured channel, the dev outbox for the rest. */
export function buildProviders(config: WorkerConfig, db: Database, log: Logger): Record<SendChannel, ChannelProvider> {
  const dev = new DevProvider(log.child("dev"));
  return {
    whatsapp: config.whatsapp ? new WhatsAppProvider(new WhatsAppClient(config.whatsapp), config.whatsapp) : dev,
    telegram: config.telegram ? new TelegramProvider(new TelegramApi(config.telegram.botToken)) : dev,
    email: config.email ? new ResendProvider(config.email, config.appUrl) : dev,
    webpush: config.webpush ? new WebPushProvider(db, config.webpush, config.appUrl) : dev,
  };
}
