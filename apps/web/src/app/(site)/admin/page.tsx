import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { LinkButton } from "@/components/ui/button";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Ops", robots: { index: false } };

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/admin");
  if (!user.isAdmin) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-20 text-center">
        <div className="mx-auto grid size-16 -rotate-6 place-items-center rounded-2xl border-2 border-ink bg-hot shadow-hard">
          <ShieldAlert className="size-7" aria-hidden />
        </div>
        <h1 className="display mt-6 text-5xl">Admins only</h1>
        <p className="mt-2 text-muted">This page is for the AaGaya team. Your watchlist is this way.</p>
        <LinkButton href="/dashboard" variant="volt" className="mt-6">
          My watchlist
        </LinkButton>
      </div>
    );
  }
  return <AdminDashboard />;
}
