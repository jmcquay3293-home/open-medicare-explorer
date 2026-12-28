import "server-only";
import { secureUrl } from "./connection";
import { Pool, type QueryResultRow } from "pg";

const globalForDb = globalThis as unknown as { pool?: Pool };

export async function query<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  globalForDb.pool ??= new Pool({
    connectionString: secureUrl(process.env.DATABASE_URL),
    max: 5,
    connectionTimeoutMillis: 10_000, // Neon can take a moment to wake up
  });
  return (await globalForDb.pool.query<T>(sql, params)).rows;
}
