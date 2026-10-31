import type { NextRequest } from "next/server";
import { eq, products, stores, type DbOrTx } from "@aagaya/db";
import type { UserDTO } from "@/lib/contracts";
import { launchMode } from "./config";
import { AppError } from "./errors";
import { getRequestUser } from "./session";

/*
 * Launch gating. In "waitlist" mode only admins can resolve or watch real stores; everyone else
 * gets 403 WAITLIST_ONLY (the UI turns it into a "join the waitlist" CTA). The demo store stays
 * open to all. In "open" mode nothing is gated.
 */

/** True when `user` may only use the demo store right now. */
export const demoOnly = (user: Pick<UserDTO, "isAdmin"> | null) => launchMode() === "waitlist" && !user?.isAdmin;

/** demoOnly() for a request; only looks the session up while in waitlist mode. */
export async function demoOnlyRequest(req: NextRequest): Promise<boolean> {
  if (launchMode() !== "waitlist") return false;
  return demoOnly(await getRequestUser(req));
}

/**
 * POST /api/watches guard: a listing from a real store is WAITLIST_ONLY for demo-only users. An
 * unknown product passes through so the normal NOT_FOUND applies.
 */
export async function assertWatchAllowed(db: DbOrTx, user: UserDTO, productId: number): Promise<void> {
  if (!demoOnly(user)) return;
  const [row] = await db
    .select({ adapter: stores.adapter })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(eq(products.id, productId));
  if (row && row.adapter !== "demo") throw new AppError("WAITLIST_ONLY");
}
