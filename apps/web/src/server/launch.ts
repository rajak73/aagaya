import type { NextRequest } from "next/server";
import { eq, products, stores, type DbOrTx } from "@aagaya/db";
import type { UserDTO } from "@/lib/contracts";
import { launchMode } from "./config";
import { AppError } from "./errors";
import { getRequestUser } from "./session";

/*
 * Launch gating. In "waitlist" mode only admins and invited waitlist members (UserDTO.earlyAccess)
 * can resolve or watch real stores; everyone else gets 403 WAITLIST_ONLY (the UI turns it into a
 * "join the waitlist" CTA). The demo store stays open to all. In "open" mode only guest (phone-less
 * demo) accounts are limited to the demo store.
 */

/** True when `user` may only use the demo store right now. */
export const demoOnly = (user: Pick<UserDTO, "earlyAccess"> | null) => launchMode() === "waitlist" && !user?.earlyAccess;

/** demoOnly() for a request; only looks the session up while in waitlist mode. */
export async function demoOnlyRequest(req: NextRequest): Promise<boolean> {
  if (launchMode() !== "waitlist") return false;
  return demoOnly(await getRequestUser(req));
}

/** Guests in open mode: real stores need a phone login. */
export const GUEST_REAL_STORE_MESSAGE = "Log in with your phone number to track real stores";

/**
 * POST /api/watches guard. Demo-only users (waitlist mode, no early access) get WAITLIST_ONLY for a
 * real-store listing; guests can only ever watch the demo store, so in open mode they get
 * FORBIDDEN. An unknown product passes through so the normal NOT_FOUND applies.
 */
export async function assertWatchAllowed(db: DbOrTx, user: UserDTO, productId: number): Promise<void> {
  const waitlistOnly = demoOnly(user);
  if (!waitlistOnly && !user.isGuest) return;
  const [row] = await db
    .select({ adapter: stores.adapter })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(eq(products.id, productId));
  if (!row || row.adapter === "demo") return;
  if (waitlistOnly) throw new AppError("WAITLIST_ONLY");
  throw new AppError("FORBIDDEN", GUEST_REAL_STORE_MESSAGE);
}
