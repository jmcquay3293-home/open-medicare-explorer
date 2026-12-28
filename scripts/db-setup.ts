/**
 * Creates the tables, then loads any CMS release that is not loaded yet.
 *
 *   npm run db:setup    schema + data (a failed download is an error)
 *   npm run db:deploy   used by Vercel builds: a failed download only warns, so
 *                       a CMS outage cannot block a release. Data loads on
 *                       production builds only; previews get a copy of it.
 */
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { unzipSync, strFromU8 } from "fflate";
import { Client } from "pg";
import { aggregatePsps, parseGpci, parseRvu, parseZip5 } from "../lib/cms/parse";
import { EXPECTED_FILE_CF, PFS_SOURCES, PSPS_SOURCE, ZIP_SOURCE, type PfsSource } from "../lib/cms/sources";

const deploy = process.argv.includes("--deploy");
const log = (m: string) => console.log(`[db] ${m}`);
for (const f of [".env.local", ".env"]) {
  try { process.loadEnvFile(f); } catch { /* no such file */ }
}

async function download(url: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; open-medicare-explorer; +https://github.com/jmcquay3293-home/open-medicare-explorer)" },
    signal: AbortSignal.timeout(15 * 60_000),
  });
  if (!res.ok || !res.body) throw new Error(`${url} answered ${res.status}`);
  return res;
}

async function unzip(url: string, want: RegExp): Promise<Record<string, string>> {
  const buf = new Uint8Array(await (await download(url)).arrayBuffer());
  const names: string[] = [];
  const files = unzipSync(buf, { filter: (f) => { names.push(f.name); return want.test(f.name); } });
  log(`${url.split("/").pop()}: ${buf.length} bytes, contains ${names.join(", ")}`);
  // CMS text files are Latin-1, not UTF-8.
  return Object.fromEntries(Object.entries(files).map(([n, b]) => [n, strFromU8(b, true)]));
}

function pick(files: Record<string, string>, re: RegExp): string {
  const hits = Object.keys(files).filter((n) => re.test(n));
  if (hits.length !== 1) throw new Error(`Expected one file matching ${re}, found: ${Object.keys(files).join(", ") || "none"}`);
  return files[hits[0]];
}

type Cell = string | number | boolean | null;
async function insertAll(db: Client, table: string, cols: Record<string, string>, rows: Cell[][]) {
  const names = Object.keys(cols);
  const selects = names.map((n, i) => `$${i + 1}::${cols[n]}[]`).join(", ");
  for (let i = 0; i < rows.length; i += 5000) {
    const batch = rows.slice(i, i + 5000);
    await db.query(
      `INSERT INTO ${table} (${names.join(", ")}) SELECT * FROM unnest(${selects})`,
      names.map((_, c) => batch.map((r) => r[c])),
    );
  }
}

async function loadOnce(
  db: Client,
  s: { dataset: string; version: string; url: string; uuid?: string },
  load: () => Promise<number>,
) {
  const { rows } = await db.query("SELECT source_version FROM sync_metadata WHERE dataset_name = $1", [s.dataset]);
  if (rows[0]?.source_version === s.version) return log(`${s.dataset}: ${s.version} already loaded`);
  const started = Date.now();
  await db.query("BEGIN");
  try {
    const count = await load();
    await db.query(
      `INSERT INTO sync_metadata VALUES ($1, $2, $3, $4, $5, now(), now())
       ON CONFLICT (dataset_name) DO UPDATE SET source_version = $2, active_cms_uuid = $3,
         source_url = $4, row_count = $5, last_checked_at = now(), last_updated_at = now()`,
      [s.dataset, s.version, s.uuid ?? null, s.url, count],
    );
    await db.query("COMMIT");
    log(`${s.dataset}: loaded ${s.version}, ${count} rows in ${Math.round((Date.now() - started) / 1000)}s`);
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  }
}

async function loadPfs(db: Client, s: PfsSource): Promise<number> {
  const files = await unzip(s.url, /(PPRRVU|GPCI).*\.csv$/i);
  // 2026 releases ship separate QP and non-QP files; 2027 combines them.
  const all = Object.keys(files).filter((n) => /PPRRVU/i.test(n));
  const qpName = all.find((n) => /(^|[^n])QPP?\b/i.test(n.replace(/non-?QPP?/i, "")));
  const mainName = all.find((n) => n !== qpName);
  if (!mainName || all.length > 2) throw new Error(`Cannot tell the RVU files apart: ${all.join(", ")}`);
  const main = parseRvu(files[mainName]);
  log(`${s.version} RVU columns: ${JSON.stringify(main.headers)}`);
  if (main.rows[0].oppsNonFacPe === null) console.warn(`[db] WARNING ${s.version}: no imaging cap columns, so capped imaging would be overpriced`);
  const qpCf = new Map(qpName ? parseRvu(files[qpName]).rows.map((r) => [`${r.hcpcs}|${r.modifier}`, r.cf]) : []);
  const gpci = parseGpci(pick(files, /GPCI/i));
  log(`${s.version} GPCI columns: ${JSON.stringify(gpci.headers)}`);

  const rows = main.rows.map((r) => ({ ...r, qp: r.qpCf ?? qpCf.get(`${r.hcpcs}|${r.modifier}`) ?? null }));

  // If CMS re-issues a file with the new law built in, applying our increase
  // too would overprice every code. Stop instead.
  const visit = rows.find((r) => r.hcpcs === "99213" && r.modifier === "");
  const want = EXPECTED_FILE_CF[s.version];
  if (!visit || +visit.cf !== +want.standard || visit.qp === null || +visit.qp !== +want.qp)
    throw new Error(`${s.version}: expected conversion factors ${want.standard}/${want.qp}, file has ${visit?.cf}/${visit?.qp}`);
  log(`${s.version} check, 99213: work ${visit.work}, office PE ${visit.nonFacPe}, MP ${visit.mp}, CF ${visit.cf}/${visit.qp}`);

  await db.query("DELETE FROM pfs_rvu WHERE source_version = $1", [s.version]);
  await db.query("DELETE FROM pfs_gpci WHERE source_version = $1", [s.version]);
  await insertAll(db, "pfs_rvu", {
    source_version: "text", hcpcs_code: "text", modifier: "text", short_desc: "text", status_code: "text",
    work_rvu: "numeric", non_fac_pe_rvu: "numeric", fac_pe_rvu: "numeric", mp_rvu: "numeric",
    non_fac_na: "boolean", fac_na: "boolean", bilat_ind: "text", global_days: "text",
    conversion_factor: "numeric", qp_conversion_factor: "numeric",
    opps_non_fac_pe_rvu: "numeric", opps_fac_pe_rvu: "numeric", opps_mp_rvu: "numeric", effective_quarter: "text",
  }, rows.map((r) => [
    s.version, r.hcpcs, r.modifier, r.desc, r.status, r.work, r.nonFacPe, r.facPe, r.mp, r.nonFacNa, r.facNa,
    r.bilat, r.globalDays, r.cf, r.qp, r.oppsNonFacPe, r.oppsFacPe, r.oppsMp, s.quarter,
  ]));
  await insertAll(db, "pfs_gpci", {
    source_version: "text", carrier: "text", locality: "text", state: "text", locality_name: "text",
    work_gpci: "numeric", pe_gpci: "numeric", mp_gpci: "numeric",
  }, gpci.rows.map((g) => [s.version, g.carrier, g.locality, g.state, g.name, g.work, g.pe, g.mp]));
  log(`${s.version}: ${gpci.rows.length} localities`);
  return rows.length;
}

async function loadZips(db: Client): Promise<number> {
  const rows = parseZip5(pick(await unzip(ZIP_SOURCE.url, /ZIP5[^/]*\.txt$/i), /ZIP5/i));
  await db.query("TRUNCATE zip_locality");
  await insertAll(db, "zip_locality", { zip: "text", carrier: "text", locality: "text", state: "text" },
    rows.map((z) => [z.zip, z.carrier, z.locality, z.state]));
  return rows.length;
}

async function loadPsps(db: Client): Promise<number> {
  const body = (await download(PSPS_SOURCE.url)).body!;
  const { groups, sourceRows } = await aggregatePsps(Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]));
  log(`PSPS: ${sourceRows} source rows added up to ${groups.length}`);
  if (groups.length > 900_000) throw new Error("PSPS summary is too large for the storage budget");
  await db.query("DELETE FROM psps_summary WHERE data_year = $1", [PSPS_SOURCE.year]);
  await insertAll(db, "psps_summary", {
    hcpcs_code: "text", modifier: "text", provider_specialty_cd: "text", data_year: "smallint",
    submitted_service_cnt: "bigint", denied_services_cnt: "bigint", denied_hidden_max: "bigint",
    hidden_volume_rows: "integer", nch_payment_amt: "numeric",
  }, groups.map((g) => [g.hcpcs, g.modifier, g.specialty, PSPS_SOURCE.year, Math.round(g.submitted),
    Math.round(g.denied), Math.round(g.deniedHiddenMax), g.hiddenRows, g.paid.toFixed(2)]));
  return groups.length;
}

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (!url) {
    if (deploy) return log("DATABASE_URL_UNPOOLED is not set, so database setup was skipped");
    throw new Error("Set DATABASE_URL_UNPOOLED in .env.local first (see .env.example)");
  }
  const db = new Client({ connectionString: url });
  await db.connect();
  let failed = 0;
  try {
    await db.query("SELECT pg_advisory_lock(726354)"); // one loader at a time
    await db.query(readFileSync("db/schema.sql", "utf8"));
    for (const s of PFS_SOURCES)
      await db.query(
        `INSERT INTO pfs_release VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (source_version) DO UPDATE SET effective_quarter = $2, effective_from = $3, effective_to = $4,
           cf_multiplier = $5, qp_cf_multiplier = $6, work_gpci_floor = $7, adjustment_note = $8`,
        [s.version, s.quarter, s.from, s.to, s.cfMultiplier, s.qpCfMultiplier, s.workGpciFloor, s.note],
      );
    log("schema is up to date");
    if (deploy && process.env.VERCEL_ENV !== "production") return log("not a production build, so data loading was skipped");

    const jobs: [Parameters<typeof loadOnce>[1], () => Promise<number>][] = [
      ...PFS_SOURCES.map((s): (typeof jobs)[number] => [
        { dataset: `Physician Fee Schedule ${s.quarter}`, version: s.version, url: s.url }, () => loadPfs(db, s)]),
      [{ dataset: "ZIP Code to Carrier Locality", version: ZIP_SOURCE.version, url: ZIP_SOURCE.url }, () => loadZips(db)],
      [{ dataset: "Physician/Supplier Procedure Summary", version: PSPS_SOURCE.version, url: PSPS_SOURCE.url, uuid: PSPS_SOURCE.uuid }, () => loadPsps(db)],
    ];
    for (const [source, load] of jobs) {
      try {
        await loadOnce(db, source, load);
      } catch (e) {
        failed++;
        console.error(`[db] FAILED ${source.dataset}:`, e instanceof Error ? e.message : e);
      }
    }
    const { rows } = await db.query("SELECT pg_size_pretty(pg_database_size(current_database())) AS size");
    log(`database size: ${rows[0].size}`);
  } finally {
    await db.end();
  }
  if (failed && !deploy) process.exitCode = 1;
}

main().catch((e) => {
  console.error("[db]", e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
