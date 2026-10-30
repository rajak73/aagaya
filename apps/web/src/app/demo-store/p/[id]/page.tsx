import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { DemoProduct } from "@/components/demo-store/demo-product";
import { safely } from "@/lib/safe";
import { getDemoProduct } from "@/server/data";

const load = cache((id: string) => safely("getDemoProduct", () => getDemoProduct(id), null));

export async function generateMetadata(props: PageProps<"/demo-store/p/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const p = await load(id);
  if (!p) return { title: "Product not found" };
  return {
    title: `${p.brand} ${p.title}`,
    description: `${p.title} by ${p.brand} (${p.colorLabel ?? "demo"}). A demo product for trying AaGaya restock alerts.`,
    openGraph: { images: [{ url: p.imageUrl, alt: p.title }] },
  };
}

export default async function DemoProductPage(props: PageProps<"/demo-store/p/[id]">) {
  const { id } = await props.params;
  const product = await load(id);
  if (!product) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <p className="text-6xl" aria-hidden>👟</p>
        <h1 className="mt-4 text-3xl font-black tracking-tight">This product walked off</h1>
        <p className="mt-2 text-black/55">We couldn&apos;t find that item in the demo store.</p>
        <Link href="/demo-store" className="mt-6 inline-flex rounded-full bg-black px-5 py-3 text-sm font-bold text-white">
          Back to the shop
        </Link>
      </div>
    );
  }
  return <DemoProduct initial={product} />;
}
