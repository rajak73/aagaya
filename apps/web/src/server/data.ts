// TODO(web-backend agent): implement. Signatures are fixed; the frontend imports these in server components.
// Each mirrors a public API route so pages can render on the server without an HTTP round trip.
import type {
  ChannelStatusDTO,
  DemoProductDTO,
  ProductPageDTO,
  PublicStatsDTO,
  StoreDTO,
} from "@/lib/contracts";

/** Same as GET /api/products/:id. Null if the product doesn't exist. */
export async function getProductPage(productId: number): Promise<ProductPageDTO | null> {
  void productId;
  return null;
}

/** Same as GET /api/stats/public. */
export async function getPublicStats(): Promise<PublicStatsDTO> {
  return { productsTracked: 0, activeWatches: 0, restocksDetected: 0, alertsSent: 0 };
}

/** Same as GET /api/stores. Enabled stores, demo store last. */
export async function listSupportedStores(): Promise<StoreDTO[]> {
  return [];
}

/** Same as GET /api/channels. */
export async function getChannelStatus(): Promise<ChannelStatusDTO> {
  return { whatsapp: false, telegram: false, email: false, webpush: false, telegramBotUsername: null };
}

/** Same as GET /api/demo-store/products. */
export async function listDemoProducts(): Promise<DemoProductDTO[]> {
  return [];
}

/** Same as GET /api/demo-store/products/:id. */
export async function getDemoProduct(id: string): Promise<DemoProductDTO | null> {
  void id;
  return null;
}
