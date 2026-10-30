import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Outbox } from "@/components/outbox/outbox";
import { devToolsEnabled } from "@/server/config";

export const metadata: Metadata = { title: "Dev outbox", robots: { index: false } };

export default function OutboxPage() {
  if (!devToolsEnabled()) notFound();
  return <Outbox />;
}
