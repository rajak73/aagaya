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
  const next = safeNext(firstParam(sp.next));
  const user = await getCurrentUser().catch(() => null);
  if (user) redirect(next);
  return <LoginCard next={next} />;
}
