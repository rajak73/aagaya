import { and, asc, demoProducts, eq, products, stores, type Database, type DbOrTx, type DemoSize } from "@aagaya/db";
import { createLogger } from "@aagaya/shared";
import type { DemoProductDTO, DemoUpdateBody } from "@/lib/contracts";
import { toDemoProductDTO } from "./dto";
import { AppError } from "./errors";
import { enqueueCheck } from "./queues";

const log = createLogger("web:demo-store");

const MAX_SIZES = 20;
const DEFAULT_RESTOCK_QTY = 3;

export async function listDemoProducts(db: DbOrTx): Promise<DemoProductDTO[]> {
  const rows = await db.select().from(demoProducts).orderBy(asc(demoProducts.createdAt), asc(demoProducts.id));
  return rows.map(toDemoProductDTO);
}

export async function getDemoProduct(db: DbOrTx, id: string): Promise<DemoProductDTO | null> {
  const [row] = await db.select().from(demoProducts).where(eq(demoProducts.id, id));
  return row ? toDemoProductDTO(row) : null;
}

/** Sizes are merged by label: listed sizes are updated (or appended), the rest are left alone. */
export function mergeSizes(current: DemoSize[], updates: NonNullable<DemoUpdateBody["sizes"]>): DemoSize[] {
  const next = current.map((s) => ({ ...s }));
  for (const u of updates) {
    const label = u.label.trim();
    const existing = next.find((s) => s.label === label);
    const qty = !u.inStock ? 0 : (u.qty ?? (existing && existing.qty > 0 ? existing.qty : DEFAULT_RESTOCK_QTY));
    if (existing) Object.assign(existing, { inStock: u.inStock, qty });
    else next.push({ label, inStock: u.inStock, qty });
  }
  if (next.length > MAX_SIZES) throw new AppError("BAD_REQUEST", `A demo product can have at most ${MAX_SIZES} sizes`);
  return next;
}

/**
 * PATCH /api/demo-store/products/:id. If AaGaya tracks this listing, queue an immediate check
 * so the toggle is noticed within a second instead of at the next poll.
 */
export async function updateDemoProduct(db: Database, id: string, body: DemoUpdateBody): Promise<DemoProductDTO> {
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(demoProducts).where(eq(demoProducts.id, id)).for("update");
    if (!row) throw new AppError("NOT_FOUND", "No such demo product");
    const [next] = await tx
      .update(demoProducts)
      .set({
        sizes: body.sizes ? mergeSizes(row.sizes, body.sizes) : row.sizes,
        pricePaise: body.pricePaise ?? row.pricePaise,
        updatedAt: new Date(),
      })
      .where(eq(demoProducts.id, id))
      .returning();
    return next!;
  });

  const [tracked] = await db
    .select({ id: products.id })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(and(eq(stores.slug, "demo"), eq(products.externalId, id)));
  if (tracked) {
    // The demo still works without the instant check (the regular poll picks it up), so don't fail the toggle.
    await enqueueCheck(tracked.id, "demo", "demo_toggle").catch((err) =>
      log.warn("could not queue demo check", { productId: tracked.id, err }),
    );
  }
  return toDemoProductDTO(updated);
}
