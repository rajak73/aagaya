import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginCard } from "@/components/auth/login-card";
import { safeNext, firstParam } from "@/lib/utils";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = {
  title: "Log in",
  description: "Log in to AaGaya with a one-time code on WhatsApp.",
  robots: { index: false },
};

export default async function LoginPage(props: PageProps<"/login">) {
  const sp = await props.searchParams;
  const rawNext = firstParam(sp.next);
  const next = safeNext(rawNext);
  const user = await getCurrentUser().catch(() => null);
  if (user) redirect(next);
  // Sent here from a gated page: say why (only when ?next= was given).
  return <LoginCard next={next} reason={rawNext ? loginReason(next) : null} />;
}

function loginReason(next: string): string {
  const path = next.split(/[?#]/)[0]!;
  if (path === "/dashboard/settings") return "Log in to manage your alerts";
  if (path === "/dashboard" || path.startsWith("/dashboard/")) return "Log in to see your watchlist";
  if (path === "/admin/waitlist") return "Log in to open the waitlist dashboard";
  if (path === "/admin" || path.startsWith("/admin/")) return "Log in to open the ops dashboard";
  if (path.startsWith("/track")) return "Log in to finish setting up your alert";
  return "Log in to continue";
}
