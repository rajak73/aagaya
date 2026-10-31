import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminOnly } from "@/components/admin/admin-ui";
import { WaitlistDashboard } from "@/components/admin/waitlist-dashboard";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Waitlist", robots: { index: false } };

export default async function AdminWaitlistPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/admin/waitlist");
  if (!user.isAdmin) return <AdminOnly />;
  return <WaitlistDashboard />;
}
