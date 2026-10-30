// TODO(web-backend agent): implement. Signatures are fixed; the frontend imports these in server components.
import type { UserDTO } from "@/lib/contracts";

/** User for the current request's session cookie, or null. Safe to call from server components and route handlers. */
export async function getCurrentUser(): Promise<UserDTO | null> {
  return null;
}
