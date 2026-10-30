import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { productDisplayName } from "@aagaya/shared";
import { DemoProduct } from "@/components/demo-store/demo-product";
import { safely } from "@/lib/safe";
import { getDemoProduct } from "@/server/data";

const load = cache((id: string) => safely("getDemoProduct", () => getDemoProduct(id), null));

export async function generateMetadata(props: PageProps<"/demo-store/p/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const p = await load(id);
  if (!p) return { title: "Product not found" };
  return {
    title: productDisplayName(p.brand, p.title),
    description: `${p.title} by ${p.brand} (${p.colorLabel ?? "demo"}). A demo product for trying AaGaya restock alerts.`,
    openGraph: { images: [{ url: p.imageUrl, alt: p.title }] },
  };
}

export default async function DemoProductPage(props: PageProps<"/demo-store/p/[id]">) {
  const { id } = await props.params;
  const product = await load(id);
  if (!product) notFound();
  return <DemoProduct initial={product} />;
}
