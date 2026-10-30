"use client";

import { NotificationBell } from "@/components/inbox";
import { useMe } from "@/lib/hooks";

/**
 * AaGaya's bell inside the demo store's AaGaya strip: people restock sizes here, so this is where
 * the "Aa gaya!" toast has to land too.
 */
export function DemoStoreBell() {
  const { user } = useMe();
  if (!user) return null;
  return <NotificationBell tone="dark" className="-my-1.5" />;
}
