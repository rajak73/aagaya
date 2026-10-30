import type { Database } from "@aagaya/db";
import type { Logger } from "@aagaya/shared";
import type { WorkerConfig } from "../config";
import type { SendChannel } from "../queues";
import { TelegramApi } from "../telegram/api";
import { DevProvider, UnconfiguredProvider } from "./dev";
import type { ChannelProvider } from "./types";
import { ResendClient, ResendProvider } from "./email";
import { TelegramProvider } from "./telegram";
import { WebPushProvider } from "./webpush";
import { WhatsAppClient, WhatsAppProvider } from "./whatsapp";

export * from "./types";

/** Real provider for every configured channel; the rest use the dev outbox, or in production refuse to send. */
export function buildProviders(config: WorkerConfig, db: Database, log: Logger): Record<SendChannel, ChannelProvider> {
  const fallback = config.production ? new UnconfiguredProvider() : new DevProvider(log.child("dev"));
  return {
    whatsapp: config.whatsapp ? new WhatsAppProvider(new WhatsAppClient(config.whatsapp), config.whatsapp) : fallback,
    telegram: config.telegram ? new TelegramProvider(new TelegramApi(config.telegram.botToken)) : fallback,
    email: config.email ? new ResendProvider(new ResendClient(config.email), config.appUrl) : fallback,
    webpush: config.webpush ? new WebPushProvider(db, config.webpush, config.appUrl) : fallback,
  };
}
