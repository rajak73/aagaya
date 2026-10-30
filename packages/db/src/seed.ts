import { sql } from "drizzle-orm";
import { KNOWN_STORES } from "@aagaya/stores";
import { createDb } from "./client";
import { demoProducts, stores, type DemoSize } from "./schema";

/** Idempotent: safe to run on every deploy. Updates store metadata, never touches user data. */

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const demoBase = process.env.DEMO_STORE_BASE_URL ?? "http://localhost:3000";

const handle = createDb(url, { max: 1 });
const { db } = handle;

const storeRows = [
  ...KNOWN_STORES.filter((s) => s.adapter !== "demo"),
  {
    slug: "demo",
    name: "AaGaya Demo Store",
    adapter: "demo" as const,
    domain: new URL(demoBase).host,
    logoUrl: "/demo/logo.svg",
    accentColor: "#c6ff3d",
  },
];

for (const s of storeRows) {
  await db
    .insert(stores)
    .values({
      slug: s.slug,
      name: s.name,
      adapter: s.adapter,
      domain: s.domain,
      logoUrl: s.logoUrl ?? null,
      accentColor: s.accentColor ?? null,
    })
    .onConflictDoUpdate({
      target: stores.slug,
      set: {
        name: sql`excluded.name`,
        adapter: sql`excluded.adapter`,
        domain: sql`excluded.domain`,
        logoUrl: sql`excluded.logo_url`,
        accentColor: sql`excluded.accent_color`,
      },
    });
}

const sizes = (labels: string[], inStock: string[]): DemoSize[] =>
  labels.map((label) => ({ label, inStock: inStock.includes(label), qty: inStock.includes(label) ? 3 : 0 }));
const UK = ["UK 6", "UK 7", "UK 8", "UK 9", "UK 10", "UK 11"];
const TOPS = ["S", "M", "L", "XL", "XXL"];

// Fictional brands only — the demo store must never look like a real shop.
const demo = [
  {
    id: "sunset-runner-2",
    title: "Sunset Runner 2",
    brand: "Bandra Kicks",
    colorLabel: "Coral / Cream",
    pricePaise: 6_499_00,
    mrpPaise: 7_999_00,
    sizes: sizes(UK, ["UK 6", "UK 7", "UK 11"]),
  },
  {
    id: "court-classic-masala",
    title: "Court Classic Lo 'Masala'",
    brand: "Gully Sole",
    colorLabel: "Turmeric / White",
    pricePaise: 4_299_00,
    mrpPaise: 4_299_00,
    sizes: sizes(UK, ["UK 10"]),
  },
  {
    id: "chai-chill-tee",
    title: "Chai & Chill Oversized Tee",
    brand: "Tapri Tees",
    colorLabel: "Washed Black",
    pricePaise: 799_00,
    mrpPaise: 1_299_00,
    sizes: sizes(TOPS, ["S", "XXL"]),
  },
  {
    id: "monsoon-shell-jacket",
    title: "Monsoon Shell Jacket",
    brand: "Barsaat Co.",
    colorLabel: "Olive",
    pricePaise: 3_499_00,
    mrpPaise: 4_999_00,
    sizes: sizes(TOPS, ["XL"]),
  },
  {
    id: "lokal-cargo",
    title: "Relaxed Utility Cargo",
    brand: "Lokal Threads",
    colorLabel: "Stone",
    pricePaise: 1_899_00,
    mrpPaise: 2_499_00,
    sizes: sizes(["28", "30", "32", "34", "36"], ["28", "36"]),
  },
  {
    id: "retro-hi-marine",
    title: "Retro Hi 'Marine Drive'",
    brand: "Gully Sole",
    colorLabel: "Navy / Sail",
    pricePaise: 5_799_00,
    mrpPaise: 5_799_00,
    sizes: sizes(UK, []),
  },
];

for (const p of demo) {
  // Only insert: re-seeding must not reset stock someone toggled during a demo.
  await db
    .insert(demoProducts)
    .values({ ...p, imageUrl: `/demo/${p.id}.svg` })
    .onConflictDoNothing();
}

await handle.close();
console.log(`seeded ${storeRows.length} stores, ${demo.length} demo products`);
