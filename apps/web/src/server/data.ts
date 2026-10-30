// Server-component data access. Each mirrors a public API route so pages can render on the
// server without an HTTP round trip; the route handlers call the same services.
import { getDb } from "@aagaya/db";
import type {
  ChannelStatusDTO,
  DemoProductDTO,
  ProductPageDTO,
  PublicStatsDTO,
  StoreDTO,
} from "@/lib/contracts";
import * as demo from "./demo-store";
import * as products from "./products";
import * as stats from "./stats";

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
