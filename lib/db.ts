import "server-only";
import { secureUrl } from "./connection";
import { Pool, type QueryResultRow } from "pg";

const globalForDb = globalThis as unknown as { pool?: Pool };

function pool(): Pool {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  globalForDb.pool ??= new Pool({
    connectionString: secureUrl(process.env.DATABASE_URL),
    max: 5,
    connectionTimeoutMillis: 10_000, // Neon can take a moment to wake up
  });
  return globalForDb.pool;
}

export async function query<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool().query<T>(sql, params)).rows;
}

/**
 * For questions that touch most of a table. Postgres cannot tell how many rows our
 * packed lists hold, so it looks clinicians up one at a time, which took 13 seconds
 * where joining whole tables takes one. Nothing here may run longer than 25 seconds.
 */
export async function bigQuery<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await pool().connect();
  let broken: Error | undefined;
  try {
    await db.query("BEGIN READ ONLY; SET LOCAL enable_nestloop = off; SET LOCAL work_mem = '48MB'; SET LOCAL statement_timeout = '25s'");
    const { rows } = await db.query<T>(sql, params);
    await db.query("COMMIT");
    return rows;
  } catch (e) {
    await db.query("ROLLBACK").catch((x: Error) => { broken = x; });
    throw e;
  } finally { db.release(broken); }
}
