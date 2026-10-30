import type { Metadata } from "next";
import { NotFoundView } from "@/components/states/not-found-view";

export const metadata: Metadata = { title: "Not found", robots: { index: false } };

export default function SiteNotFound() {
  return <NotFoundView />;
}
