import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { AdminOnly } from "@/components/admin/admin-ui";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Ops", robots: { index: false } };

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/admin");
  if (!user.isAdmin) return <AdminOnly />;
  return <AdminDashboard />;
}
