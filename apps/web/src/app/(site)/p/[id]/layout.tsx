import { notFound } from "next/navigation";
import { eq, getDb, products } from "@aagaya/db";
import { safely } from "@/lib/safe";

/**
 * Cheap existence check *outside* the page's loading.tsx boundary: once the skeleton streams the
 * status is fixed at 200, so an unknown id must 404 here, before any Suspense boundary.
 */
export default async function ProductLayout({ children, params }: LayoutProps<"/p/[id]">) {
  const { id: raw } = await params;
  const id = /^\d{1,15}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  // DB trouble: let the page render its own fallback rather than claiming the product is gone.
  const exists = await safely(
    "productExists",
    async () => (await getDb().select({ id: products.id }).from(products).where(eq(products.id, id)).limit(1)).length > 0,
    true,
  );
  if (!exists) notFound();
  return children;
}
