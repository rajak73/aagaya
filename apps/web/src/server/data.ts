// Server-component data access. Each mirrors a public API route so pages can render on the
// server without an HTTP round trip; the route handlers call the same services.
import { getDb } from "@aagaya/db";
import type {
  ChannelStatusDTO,
  DemoProductDTO,
  LaunchMode,
  ProductPageDTO,
  PublicStatsDTO,
  StoreDTO,
  WaitlistMeDTO,
  WaitlistStatsDTO,
} from "@/lib/contracts";
import { launchMode, waitlistGoal } from "./config";
import * as demo from "./demo-store";
import * as products from "./products";
import { getCurrentWaitlistEntryId } from "./session";
import * as stats from "./stats";
import * as waitlist from "./waitlist";

/** Same as GET /api/products/:id. Null if the product doesn't exist. */
export async function getProductPage(productId: number): Promise<ProductPageDTO | null> {
  if (!Number.isSafeInteger(productId) || productId <= 0) return null;
  return products.getProductPage(getDb(), productId);
}

/** Same as GET /api/stats/public. */
export async function getPublicStats(): Promise<PublicStatsDTO> {
  return stats.getPublicStats(getDb());
}

/** Same as GET /api/stores. Enabled stores, demo store last. */
export async function listSupportedStores(): Promise<StoreDTO[]> {
  return stats.listSupportedStores(getDb());
}

/** Same as GET /api/channels. */
export async function getChannelStatus(): Promise<ChannelStatusDTO> {
  return stats.getChannelStatus();
}

/** Same as GET /api/demo-store/products. */
export async function listDemoProducts(): Promise<DemoProductDTO[]> {
  return demo.listDemoProducts(getDb());
}

/** Same as GET /api/demo-store/products/:id. */
export async function getDemoProduct(id: string): Promise<DemoProductDTO | null> {
  return demo.getDemoProduct(getDb(), id);
}

/** For the root layout's AppConfig: { launchMode, waitlistGoal }. */
export function getLaunchConfig(): { launchMode: LaunchMode; waitlistGoal: number } {
  return { launchMode: launchMode(), waitlistGoal: waitlistGoal() };
}

/** Same as GET /api/waitlist/stats. */
export async function getWaitlistStats(): Promise<WaitlistStatsDTO> {
  return waitlist.getWaitlistStats(getDb());
}

/** Same as GET /api/waitlist/me: the visitor's own entry from the waitlist cookie, or null. */
export async function getMyWaitlistEntry(): Promise<WaitlistMeDTO | null> {
  const id = await getCurrentWaitlistEntryId();
  return id === null ? null : waitlist.getWaitlistEntryDTO(getDb(), id);
}
