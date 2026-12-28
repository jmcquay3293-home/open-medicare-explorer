import { DATASET_COUNT } from "@/lib/cms/sources";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const datasets = await query("SELECT dataset_name, source_version, row_count FROM sync_metadata ORDER BY dataset_name");
    const [{ mb }] = await query<{ mb: number }>("SELECT round(pg_database_size(current_database()) / 1048576.0)::int AS mb");
    return Response.json({ status: datasets.length >= DATASET_COUNT ? "ok" : "data_incomplete", database: "connected", databaseMb: mb, datasets });
  } catch (e) {
    console.error("health check failed", e); // details stay in the server log
    return Response.json({ status: "error", database: "unreachable" }, { status: 503 });
  }
}
