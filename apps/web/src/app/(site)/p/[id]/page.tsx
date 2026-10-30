import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { productDisplayName } from "@aagaya/shared";
import { LiveProduct } from "@/components/product-page/live-product";
import { isSoldOut } from "@/lib/product";
import { safely } from "@/lib/safe";
import { getProductPage } from "@/server/data";

const load = cache(async (rawId: string) => {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return safely("getProductPage", () => getProductPage(id), null);
});

export async function generateMetadata(props: PageProps<"/p/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const page = await load(id);
  if (!page) return { title: "Product not found" };
  const p = page.product;
  const name = productDisplayName(p.brand, p.title);
  const soldOut = p.variants.filter(isSoldOut).map((v) => v.sizeLabel);
  const description =
    p.watcherCount > 0
      ? `${p.watcherCount} ${p.watcherCount === 1 ? "person is" : "people are"} waiting for ${name} to restock on ${p.store.name}. Get a WhatsApp ping the second your size is back.`
      : `${soldOut.length ? `${soldOut.slice(0, 4).join(", ")} sold out. ` : ""}Get a WhatsApp ping the second your size of ${name} restocks on ${p.store.name}.`;
  // Social apps don't render SVG previews (demo products), so those fall back to the site card.
  const images =
    p.imageUrl && !/\.svg(\?|$)/i.test(p.imageUrl)
      ? [{ url: p.imageUrl, alt: name }]
      : [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "AaGaya — restock alerts" }];
  return {
    title: `${name} — restock alerts`,
    description,
    openGraph: { title: `${name} · restock alerts on AaGaya`, description, type: "website", images },
    twitter: { card: "summary_large_image", title: `${name} · AaGaya`, description, images: images.map((i) => i.url) },
  };
}

export default async function ProductPage(props: PageProps<"/p/[id]">) {
  const { id } = await props.params;
  const page = await load(id);
  if (!page) notFound();
  return <LiveProduct initial={page} />;
}
