import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import { createDb } from "./client";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const handle = createDb(url, { max: 1 });
const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));
await migrate(handle.db, { migrationsFolder });
await handle.close();
console.log(`migrated ${url.replace(/\/\/[^@]*@/, "//***@")}`);
