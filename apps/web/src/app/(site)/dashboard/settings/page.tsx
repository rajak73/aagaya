import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Settings } from "@/components/settings/settings";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Alert settings", robots: { index: false } };

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/dashboard/settings");
  return <Settings />;
}
