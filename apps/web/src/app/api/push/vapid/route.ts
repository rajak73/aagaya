import { channelConfig, getEnv } from "@aagaya/shared";
import { json, route } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = route(async () =>
  json({ publicKey: channelConfig().webpush ? (getEnv().VAPID_PUBLIC_KEY ?? null) : null }),
);
