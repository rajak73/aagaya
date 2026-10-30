import { getDb } from "@aagaya/db";
import { listDemoProducts } from "@/server/demo-store";
import { json, route } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = route(async () => json({ products: await listDemoProducts(getDb()) }));
