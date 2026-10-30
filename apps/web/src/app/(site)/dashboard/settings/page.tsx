import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Settings } from "@/components/settings/settings";
import { firstParam } from "@/lib/utils";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Alert settings", robots: { index: false } };

export default async function SettingsPage(props: PageProps<"/dashboard/settings">) {
  const user = await getCurrentUser();
  const email = firstParam((await props.searchParams).email);
  const emailStatus = email === "verified" || email === "invalid" ? email : undefined;
  if (!user) redirect(`/login?next=${encodeURIComponent(`/dashboard/settings${emailStatus ? `?email=${emailStatus}` : ""}`)}`);
  return <Settings emailStatus={emailStatus} />;
}
