import type { Metadata } from "next";
import { Outbox } from "@/components/outbox/outbox";

export const metadata: Metadata = { title: "Dev outbox", robots: { index: false } };

export default function OutboxPage() {
  return <Outbox />;
}
