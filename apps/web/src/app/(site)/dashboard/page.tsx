import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Dashboard } from "@/components/dashboard/dashboard";
import { demoProductUrl } from "@/lib/demo";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "My watchlist", robots: { index: false } };

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/dashboard");
  return <Dashboard demoUrl={demoProductUrl()} />;
}
