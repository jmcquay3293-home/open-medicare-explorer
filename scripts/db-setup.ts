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
import { aggregatePsps, parseGpci, parseOppsCap, parseRvu, parseZip5, type GpciRow, type RvuRow } from "../lib/cms/parse";
import { secureUrl } from "../lib/connection";
import { applyWorkFloor, calculatePayment } from "../lib/pfs/payment";
import { isPayable } from "../lib/pfs/rules";
import { EXPECTED_FILE_CF, NPPES_SOURCE, PFS_LOADER_REV, PFS_SOURCES, PROVIDER_SOURCE, PSPS_SOURCE, ZIP_LOADER_REV, ZIP_SOURCE, type PfsSource } from "../lib/cms/sources";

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
  s: { dataset: string; version: string; url: string; uuid?: string; rev?: number },
  load: () => Promise<number>,
) {
  const rev = s.rev ?? 1;
  const { rows } = await db.query("SELECT source_version, loader_rev FROM sync_metadata WHERE dataset_name = $1", [s.dataset]);
  if (rows[0]?.source_version === s.version && rows[0].loader_rev === rev) return log(`${s.dataset}: ${s.version} already loaded`);
  const started = Date.now();
  await db.query("BEGIN");
  try {
    const count = await load();
    await db.query(
      `INSERT INTO sync_metadata (dataset_name, source_version, active_cms_uuid, source_url, row_count, loader_rev, last_checked_at, last_updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, now(), now())
       ON CONFLICT (dataset_name) DO UPDATE SET source_version = $2, active_cms_uuid = $3,
         source_url = $4, row_count = $5, loader_rev = $6, last_checked_at = now(), last_updated_at = now()`,
      [s.dataset, s.version, s.uuid ?? null, s.url, count, rev],
    );
    await db.query("COMMIT");
    log(`${s.dataset}: loaded ${s.version}, ${count} rows in ${Math.round((Date.now() - started) / 1000)}s`);
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  }
}

/** Prices every code and locality in CMS's OPPSCAP file and compares to the cent. */
function checkAgainstCms(s: PfsSource, rvus: RvuRow[], gpcis: GpciRow[], capText: string) {
  const rvu = new Map(rvus.map((r) => [`${r.hcpcs}|${r.modifier}`, r]));
  const gpci = new Map(gpcis.map((g) => [`${g.carrier}|${g.locality}`, g]));
  let checked = 0, exact = 0, withinCent = 0, unmatched = 0;
  const off: string[] = [];
  for (const c of parseOppsCap(capText)) {
    const r = rvu.get(`${c.hcpcs}|${c.modifier}`), g = gpci.get(`${c.carrier}|${c.locality}`);
    if (!r || !g) { unmatched++; continue; }
    if (!isPayable(r.status)) continue;
    for (const [pe, opps, theirs] of [[r.nonFacPe, r.opps?.nonFacPe, c.nonFacility], [r.facPe, r.opps?.facPe, c.facility]] as const) {
      if (+theirs === 0) continue;
      const ours = calculatePayment({
        workRvu: r.work, peRvu: pe, mpRvu: r.mp, workGpci: applyWorkFloor(g.work, s.workGpciFloor), peGpci: g.pe, mpGpci: g.mp,
        conversionFactor: r.cf, oppsPeRvu: opps, oppsMpRvu: r.opps?.mp,
      }).allowed;
      const cents = Math.abs(Math.round(+ours * 100) - Math.round(+theirs * 100));
      checked++;
      if (cents === 0) exact++;
      if (cents <= 1) withinCent++;
      else if (off.length < 12) off.push(`${c.hcpcs}-${c.modifier} ${c.carrier}/${c.locality} ours ${ours} CMS ${theirs}`);
    }
  }
  log(`${s.version} price check against CMS: ${checked} prices, ${exact} exact, ${withinCent} within 1 cent, ${unmatched} rows unmatched`);
  if (off.length) log(`${s.version} differences: ${off.join("; ")}`);
}

async function loadPfs(db: Client, s: PfsSource): Promise<number> {
  const files = await unzip(s.url, /(PPRRVU|GPCI|OPPSCAP).*\.csv$/i);
  // 2026 releases ship separate QP and non-QP files; 2027 combines them.
  const all = Object.keys(files).filter((n) => /PPRRVU/i.test(n));
  const qpName = all.find((n) => /(^|[^n])QPP?\b/i.test(n.replace(/non-?QPP?/i, "")));
  const mainName = all.find((n) => n !== qpName);
  if (!mainName || all.length > 2) throw new Error(`Cannot tell the RVU files apart: ${all.join(", ")}`);
  const main = parseRvu(files[mainName]);
  log(`${s.version} RVU columns: ${JSON.stringify(main.headers)}`);
  if (main.rows[0].opps === null) console.warn(`[db] WARNING ${s.version}: no imaging cap columns, so capped imaging would be overpriced`);
  const qpRows = new Map(qpName ? parseRvu(files[qpName]).rows.map((r) => [`${r.hcpcs}|${r.modifier}`, r]) : []);
  const gpci = parseGpci(pick(files, /GPCI/i));
  log(`${s.version} GPCI columns: ${JSON.stringify(gpci.headers)}`);

  const rows = main.rows.map((r) => {
    const q = qpRows.get(`${r.hcpcs}|${r.modifier}`);
    return { ...r, qp: r.qpCf ?? q?.cf ?? null, qpOpps: r.qpOpps ?? q?.opps ?? null };
  });

  // A different factor means CMS changed the rates or we misread the file.
  const visit = rows.find((r) => r.hcpcs === "99213" && r.modifier === "");
  const want = EXPECTED_FILE_CF[s.version];
  if (!visit || +visit.cf !== +want.standard || (visit.qp === null ? null : +visit.qp) !== (want.qp === null ? null : +want.qp))
    throw new Error(`${s.version}: expected conversion factors ${want.standard}/${want.qp}, file has ${visit?.cf}/${visit?.qp}`);
  log(`${s.version} check, 99213: work ${visit.work}, office PE ${visit.nonFacPe}, MP ${visit.mp}, CF ${visit.cf}/${visit.qp}`);

  try {
    checkAgainstCms(s, rows, gpci.rows, pick(files, /OPPSCAP/i));
  } catch (e) {
    console.error(`[db] price check could not run for ${s.version}:`, e instanceof Error ? e.message : e);
  }

  await db.query("DELETE FROM pfs_rvu WHERE source_version = $1", [s.version]);
  await db.query("DELETE FROM pfs_gpci WHERE source_version = $1", [s.version]);
  await insertAll(db, "pfs_rvu", {
    source_version: "text", hcpcs_code: "text", modifier: "text", short_desc: "text", status_code: "text",
    work_rvu: "numeric", non_fac_pe_rvu: "numeric", fac_pe_rvu: "numeric", mp_rvu: "numeric",
    non_fac_na: "boolean", fac_na: "boolean", bilat_ind: "text", global_days: "text", mult_ind: "text",
    conversion_factor: "numeric", qp_conversion_factor: "numeric",
    opps_non_fac_pe_rvu: "numeric", opps_fac_pe_rvu: "numeric", opps_mp_rvu: "numeric",
    qp_opps_non_fac_pe_rvu: "numeric", qp_opps_fac_pe_rvu: "numeric", qp_opps_mp_rvu: "numeric", effective_quarter: "text",
  }, rows.map((r) => [
    s.version, r.hcpcs, r.modifier, r.desc, r.status, r.work, r.nonFacPe, r.facPe, r.mp, r.nonFacNa, r.facNa,
    r.bilat, r.globalDays, r.mult, r.cf, r.qp, r.opps?.nonFacPe ?? null, r.opps?.facPe ?? null, r.opps?.mp ?? null,
    r.qpOpps?.nonFacPe ?? null, r.qpOpps?.facPe ?? null, r.qpOpps?.mp ?? null, s.quarter,
  ]));
  await insertAll(db, "pfs_gpci", {
    source_version: "text", carrier: "text", locality: "text", state: "text", locality_name: "text",
    work_gpci: "numeric", pe_gpci: "numeric", mp_gpci: "numeric",
  }, gpci.rows.map((g) => [s.version, g.carrier, g.locality, g.state, g.name, g.work, g.pe, g.mp]));
  log(`${s.version}: ${gpci.rows.length} localities`);
  return rows.length;
}

async function loadZips(db: Client): Promise<number> {
  const rows = parseZip5(pick(await unzip(ZIP_SOURCE.url, /ZIP5_[^/]*\.txt$/i), /ZIP5/i));
  const { rows: [m] } = await db.query(
    `SELECT count(*)::int AS n FROM unnest($1::text[], $2::text[]) z(c, l)
     WHERE EXISTS (SELECT 1 FROM pfs_gpci g WHERE g.carrier = z.c AND g.locality = z.l)`,
    [rows.map((z) => z.carrier), rows.map((z) => z.locality)]);
  log(`ZIP5: ${m.n} of ${rows.length} rows match a payment locality`);
  await db.query("TRUNCATE zip_locality");
  await insertAll(db, "zip_locality", { zip: "text", carrier: "text", locality: "text", state: "text", needs_plus4: "boolean" },
    rows.map((z) => [z.zip, z.carrier, z.locality, z.state, z.needsPlus4]));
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
  const db = new Client({ connectionString: secureUrl(url) });
  await db.connect();
  let failed = 0;
  try {
    await db.query("SELECT pg_advisory_lock(726354)"); // one loader at a time
    await db.query(readFileSync("db/schema.sql", "utf8"));
    for (const s of PFS_SOURCES)
      await db.query(
        `INSERT INTO pfs_release (source_version, effective_quarter, effective_from, effective_to, work_gpci_floor, adjustment_note, compare_year, early_cf)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (source_version) DO UPDATE SET effective_quarter = $2, effective_from = $3, effective_to = $4,
           work_gpci_floor = $5, adjustment_note = $6, compare_year = $7, early_cf = $8`,
        [s.version, s.quarter, s.from, s.to, s.workGpciFloor, s.note, s.compareYear ?? null, s.earlyCf ?? null],
      );
    // Live sources hold no rows here, only which release the app should ask for.
    for (const s of [{ ...PROVIDER_SOURCE }, { ...NPPES_SOURCE, uuid: null }])
      await db.query(
        `INSERT INTO sync_metadata (dataset_name, source_version, active_cms_uuid, source_url, last_checked_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (dataset_name) DO UPDATE SET source_version = $2, active_cms_uuid = $3, source_url = $4, last_checked_at = now()`,
        [s.dataset, s.version, s.uuid, s.url],
      );
    log("schema is up to date");
    if (deploy && process.env.VERCEL_ENV !== "production") return log("not a production build, so data loading was skipped");

    const jobs: [Parameters<typeof loadOnce>[1], () => Promise<number>][] = [
      ...PFS_SOURCES.map((s): (typeof jobs)[number] => [
        { dataset: `Physician Fee Schedule ${s.quarter}`, version: s.version, url: s.url, rev: PFS_LOADER_REV }, () => loadPfs(db, s)]),
      [{ dataset: "ZIP Code to Carrier Locality", version: ZIP_SOURCE.version, url: ZIP_SOURCE.url, rev: ZIP_LOADER_REV }, () => loadZips(db)],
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
