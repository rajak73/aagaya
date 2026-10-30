import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { cache } from "react";
import { getDb } from "@aagaya/db";
import { SESSION_COOKIE } from "@aagaya/shared";
import type { UserDTO } from "@/lib/contracts";
import { getSessionUser } from "./auth";
import { isProduction } from "./config";
import { AppError } from "./errors";

// One lookup per request even if the layout and the page both ask.
const currentUser = cache(async (): Promise<UserDTO | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return getSessionUser(getDb(), token);
});

/** User for the current request's session cookie, or null. Safe to call from server components and route handlers. */
export async function getCurrentUser(): Promise<UserDTO | null> {
  return currentUser();
}

// ---- route handler helpers (take the request explicitly, so handlers stay testable)

export const sessionToken = (req: NextRequest) => req.cookies.get(SESSION_COOKIE)?.value;

export const getRequestUser = (req: NextRequest) => getSessionUser(getDb(), sessionToken(req));

export async function requireUser(req: NextRequest): Promise<UserDTO> {
  const user = await getRequestUser(req);
  if (!user) throw new AppError("UNAUTHORIZED");
  return user;
}

export async function requireAdmin(req: NextRequest): Promise<UserDTO> {
  const user = await requireUser(req);
  if (!user.isAdmin) throw new AppError("FORBIDDEN");
  return user;
}

const cookieBase = () => ({ httpOnly: true, sameSite: "lax" as const, secure: isProduction(), path: "/" });

export function setSessionCookie(res: NextResponse, token: string, expiresAt: Date) {
  res.cookies.set(SESSION_COOKIE, token, { ...cookieBase(), expires: expiresAt });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { ...cookieBase(), maxAge: 0 });
}
