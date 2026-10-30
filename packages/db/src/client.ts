import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** Anything you can run queries on: the pool or an open transaction. */
export type DbOrTx = Database | Tx;

export interface DbHandle {
  db: Database;
  client: postgres.Sql;
  close(): Promise<void>;
}

export function createDb(url: string, opts: { max?: number } = {}): DbHandle {
  const client = postgres(url, { max: opts.max ?? 10, onnotice: () => {} });
  const db = drizzle(client, { schema });
  return { db, client, close: () => client.end({ timeout: 5 }) };
}

// Survives Next.js dev hot reloads, which would otherwise open a new pool per reload.
const g = globalThis as unknown as { __aagayaDb?: DbHandle };

/** Process-wide pool built from DATABASE_URL. */
export function getDb(): Database {
  if (!g.__aagayaDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    g.__aagayaDb = createDb(url);
  }
  return g.__aagayaDb.db;
}

export async function closeDb(): Promise<void> {
  if (g.__aagayaDb) {
    await g.__aagayaDb.close();
    g.__aagayaDb = undefined;
  }
}
