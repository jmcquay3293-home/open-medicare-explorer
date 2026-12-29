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
import { parse } from "csv-parse";
import { unzipSync, strFromU8 } from "fflate";
import { Client } from "pg";
import { aggregatePsps, parseGpci, parseOppsCap, parseRvu, parseZip5, type GpciRow, type RvuRow } from "../lib/cms/parse";
import { apiQuery, API_MAX_IN, API_MAX_ROWS, asRows, dataUrl, statsUrl, str, type Filters, type RawRow } from "../lib/cms/data-api";
import { ADVANCED_TYPES, advancedProfession, groupSpecialty, professionOf, STATED } from "../lib/coding/professions";
import { CODING_COLUMNS, GROUP_COLUMNS, toCodingRow, toGroupRow } from "../lib/coding/rows";
import { buildLinks, buildPeers, codeMix, type CodingRow, type GroupRow, type Links, type PeerRow } from "../lib/coding/stats";
import { REGISTRY_DATASET, REGISTRY_REV, syncRegistry } from "./npi-registry";
import { secureUrl } from "../lib/connection";
import { applyWorkFloor, calculatePayment } from "../lib/pfs/payment";
import { isPayable } from "../lib/pfs/rules";
import { CODING_LOADER_REV, CODING_SOURCE, ENROLLMENT_SOURCE, EXPECTED_FILE_CF, GROUP_SOURCE, NPPES_SOURCE, PFS_LOADER_REV, PFS_SOURCES, PROVIDER_SOURCE, PSPS_SOURCE, ZIP_LOADER_REV, ZIP_SOURCE, type PfsSource } from "../lib/cms/sources";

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
  s: { dataset: string; version: string; url: string; uuid?: string; rev?: number; tables?: string[] },
  load: () => Promise<number>,
) {
  const rev = s.rev ?? 1;
  const { rows } = await db.query("SELECT source_version, loader_rev FROM sync_metadata WHERE dataset_name = $1", [s.dataset]);
  if (rows[0]?.source_version === s.version && rows[0].loader_rev === rev) return log(`${s.dataset}: ${s.version} already loaded`);
  const started = Date.now();
  await db.query("BEGIN");
  // The database drops a connection that waits five minutes, and some downloads take longer.
  const awake = setInterval(() => void db.query("SELECT 1").catch(() => {}), 60_000);
  try {
    const count = await load();
    // Bulk loads leave indexes about a third larger than they need to be.
    for (const t of s.tables ?? []) await db.query(`REINDEX TABLE ${t}`);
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
  } finally { clearInterval(awake); }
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

async function inParallel<T, R>(items: T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await work(items[i]); }
  }));
  return out;
}

async function getJson(url: string): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`data.cms.gov answered ${res.status}`);
      return await res.json();
    } catch (e) {
      if (attempt === 4) throw e;
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

/** Every row that fits the filters. Fails unless the number of rows is what CMS says it should be. */
async function fetchAll<T = RawRow>(uuid: string, filters: Filters, columns: readonly string[], shape: (r: RawRow) => T = (r) => r as T): Promise<T[]> {
  const found = Number(((await getJson(statsUrl(uuid, apiQuery(filters)))) as { found_rows?: unknown }).found_rows);
  if (!Number.isInteger(found) || found < 1) throw new Error(`No rows for ${JSON.stringify(filters)}`);
  const offsets = Array.from({ length: Math.ceil(found / API_MAX_ROWS) }, (_, i) => i * API_MAX_ROWS);
  const pages = await inParallel(offsets, 4, async (offset) => {
    const q = apiQuery(filters, columns);
    q.set("size", String(API_MAX_ROWS)); q.set("offset", String(offset));
    return asRows(await getJson(dataUrl(uuid, q))).map(shape);
  });
  const rows = pages.flat();
  if (rows.length !== found) throw new Error(`Expected ${found} rows for ${JSON.stringify(filters)}, got ${rows.length}`);
  return rows;
}

interface Biller { name: string; city: string; organization: boolean; states: Set<string>; services: number; grouped: boolean }
/** `advanced`: rows of nurse practitioners and PAs, whose specialty is known only once their groups are. */
interface Billing { uses: string[][]; peers: [string, PeerRow][]; billers: Map<string, Biller>; advanced: CodingRow[]; services: number; rows: number }
/** Millions of rows repeat the same few names and ids. Keeping one copy of each saves hundreds of megabytes. */
const seen = new Map<string, string>();
const one = (s: string) => { const have = seen.get(s); if (have !== undefined) return have; seen.set(s, s); return s; };

function summarize(out: Billing, id: string, rows: CodingRow[], organizations = false) {
  for (const r of buildPeers(rows, organizations)) out.peers.push([id, r]);
  for (const [state, here] of Map.groupBy(rows.filter((r) => !r.drug), (r) => r.state))
    for (const [code, own] of Map.groupBy(here, (r) => r.code)) {
      const people = [...Map.groupBy(own, (r) => r.npi)].sort(([a], [b]) => (a < b ? -1 : 1)).map(([npi, r]) => ({ npi, use: codeMix(r).codes[0] }));
      out.uses.push([id, state, code, `{${people.map((x) => x.npi)}}`, `{${people.map((x) => x.use.services)}}`, `{${people.map((x) => x.use.days)}}`]);
    }
}

/** Reads the billing rows once for both jobs below. Rows are summed up one specialty at a time, since all of them together would not fit in memory. */
let billing: Promise<Billing> | undefined;
const allBilling = () => (billing ??= (async () => {
  const out: Billing = { uses: [], peers: [], billers: new Map(), advanced: [], services: 0, rows: 0 };
  const sources: { name: string; filter: Filters; ok: (type: string) => boolean; grouped: boolean; done: (rows: CodingRow[]) => void }[] = [
    ...STATED.map((p) => ({
      name: p.name, filter: p.labels ? { in: { Rndrng_Prvdr_Type: [...p.labels] } } : { contains: { Rndrng_Prvdr_Type: p.match! } }, ok: (t: string) => professionOf(t) === p,
      grouped: p.groups !== null, done: (rows: CodingRow[]) => summarize(out, p.id, rows, p.kind === "facility"),
    })),
    ...ADVANCED_TYPES.map((type) => ({ name: `${type}s`, filter: { equals: { Rndrng_Prvdr_Type: type } }, ok: (t: string) => t === type, grouped: true, done: (rows: CodingRow[]) => { for (const r of rows) out.advanced.push(r); } })),
  ];
  for (const p of sources) {
    const types = new Map<string, number>(), keys = new Set<string>();
    const rows = await fetchAll(CODING_SOURCE.uuid, p.filter, CODING_COLUMNS, (raw): CodingRow => {
      const r = toCodingRow(raw), npi = one(r.npi), state = one(r.state);
      if (!p.ok(r.type)) throw new Error(`${p.name}: CMS returned a row typed ${r.type}`);
      types.set(r.type, (types.get(r.type) ?? 0) + 1);
      keys.add(`${npi}|${r.code}|${r.facility}`);
      let b = out.billers.get(npi);
      if (!b) out.billers.set(npi, (b = { name: r.name, city: one(r.city), organization: r.organization, states: new Set<string>(), services: 0, grouped: false }));
      b.states.add(state); b.grouped ||= p.grouped && !r.organization;
      if (!r.drug) { b.services += r.services; out.services += r.services; }
      return { npi, code: one(r.code), state, organization: r.organization, drug: r.drug, services: r.services, days: r.days };
    });
    if (keys.size !== rows.length) throw new Error(`${p.name}: ${rows.length - keys.size} repeated rows, so some pages overlapped and others are missing`);
    p.done(rows);
    out.rows += rows.length;
    log(`${p.name}: ${rows.length} rows (${[...types].map(([t, n]) => `${t} ${n}`).join(", ")}), memory ${Math.round(process.memoryUsage().heapUsed / 1e6)} MB`);
  }
  return out;
})());

async function sumCoding(db: Client) {
  await db.query("TRUNCATE coding_total");
  await db.query(`INSERT INTO coding_total SELECT profession, state, array_agg(npi ORDER BY npi), array_agg(t ORDER BY npi) FROM (
    SELECT c.profession, c.state, u.npi, sum(u.s::float8)::real AS t FROM coding_use c, unnest(c.npis, c.services) u(npi, s) GROUP BY 1, 2, 3) x GROUP BY 1, 2`);
}

async function loadCoding(db: Client): Promise<number> {
  const all = await allBilling(), { uses, peers, services, rows } = all, { links, specialties } = await allLinks();
  const groupsOf = Map.groupBy(links.clinicians, (c) => c.npi);
  const placed = Map.groupBy(all.advanced.splice(0), (r) => advancedProfession((groupsOf.get(r.npi) ?? []).map((c) => specialties.get(c.pacId) ?? "")).id);
  for (const [id, own] of placed) {
    summarize(all, id, own);
    log(`${id}: ${new Set(own.map((r) => r.npi)).size} NPs and PAs, ${own.length} rows`);
  }
  await db.query("TRUNCATE coding_peer, coding_use");
  // Arrays of arrays cannot go through unnest, so lists travel as text.
  for (let i = 0; i < uses.length; i += 1000) {
    const b = uses.slice(i, i + 1000);
    await db.query(
      `INSERT INTO coding_use SELECT p, s, c, n::bigint[], v::real[], d::real[]
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) t(p, s, c, n, v, d)`,
      [0, 1, 2, 3, 4, 5].map((k) => b.map((u) => u[k])));
  }
  await insertAll(db, "coding_peer", {
    profession: "text", state: "text", hcpcs_code: "text", billers: "integer", peers: "integer", services: "bigint", total_services: "bigint",
    share_p10: "real", share_p50: "real", share_p90: "real", per_day_p10: "real", per_day_p50: "real", per_day_p90: "real",
  }, peers.map(([id, r]) => [id, r.state, r.code, r.billers, r.peers, Math.round(r.services), Math.round(r.totalServices), ...r.share, ...r.perDay]));
  // Everything stored must add back up to what CMS sent.
  const { rows: [kept] } = await db.query("SELECT sum(s::float8) AS n FROM coding_use, unnest(services) s");
  if (Math.abs(kept.n - services) > services * 1e-6) throw new Error(`Stored ${kept.n} services, but CMS sent ${services}`);
  await sumCoding(db);
  log(`coding patterns: ${Math.round(services)} services stored`);
  return rows;
}

/** From CMS's complete enrollment files: group links for these clinicians, and what kinds of clinicians each group enrollment has. */
async function laterLinks(billedIn: Map<string, Set<string>>): Promise<{ later: { npi: string; to: string }[]; members: Map<string, Map<string, number>> }> {
  const npiOf = new Map<string, string>(), typeOf = new Map<string, string>();
  await fetchAll(ENROLLMENT_SOURCE.uuid, { contains: { PROVIDER_TYPE_DESC: "PRACTITIONER" } }, ["NPI", "ENRLMT_ID", "PROVIDER_TYPE_DESC"], (r) => {
    const id = str(r, "ENRLMT_ID"), npi = str(r, "NPI");
    typeOf.set(id, one(str(r, "PROVIDER_TYPE_DESC")));
    if (billedIn.has(npi)) npiOf.set(id, one(npi));
    return null;
  });
  const body = (await download(ENROLLMENT_SOURCE.reassignments)).body!;
  const later: { npi: string; to: string }[] = [], members = new Map<string, Map<string, number>>();
  let read = 0;
  for await (const r of Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]).pipe(parse({ columns: true, bom: true, trim: true })) as AsyncIterable<Record<string, string>>) {
    if (!r.REASGN_BNFT_ENRLMT_ID || !r.RCV_BNFT_ENRLMT_ID) throw new Error(`Reassignment file columns changed: ${Object.keys(r).join(", ")}`);
    read++;
    const to = one(r.RCV_BNFT_ENRLMT_ID), npi = npiOf.get(r.REASGN_BNFT_ENRLMT_ID), type = typeOf.get(r.REASGN_BNFT_ENRLMT_ID);
    if (npi) later.push({ npi, to });
    if (!type) continue;
    const m = members.get(to) ?? new Map<string, number>();
    members.set(to, m.set(type, (m.get(type) ?? 0) + 1));
  }
  log(`enrollment file: ${typeOf.size} clinician enrollments, ${npiOf.size} of billing clinicians, ${later.length} of ${read} reassignments are theirs, memory ${Math.round(process.memoryUsage().heapUsed / 1e6)} MB`);
  return { later, members };
}

interface AllLinks { links: Links; specialties: Map<string, string>; enrollment: Map<string, { npis: Set<string> }> }
let linking: Promise<AllLinks> | undefined;
const allLinks = () => (linking ??= (async () => {
  const { billers, services: total } = await allBilling();
  const billedIn = new Map([...billers].filter(([, b]) => b.grouped).map(([npi, b]) => [npi, b.states]));
  const lists: GroupRow[][] = [];
  for (const uuid of GROUP_SOURCE.snapshots) {
    // The search words never match the same record, so every record is kept: their number is checked against CMS's own count.
    const list: GroupRow[] = [], kinds = new Map<string, number>();
    for (const words of [...STATED.flatMap((p) => p.groups ?? []), ...ADVANCED_TYPES])
      await fetchAll(uuid, { contains: { "Individual Specialty Description": words } }, GROUP_COLUMNS, (raw) => {
        const g = toGroupRow(raw), kind = `${words}/${str(raw, "Record Type")}`;
        kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
        if (g && billedIn.has(g.npi)) list.push({ npi: one(g.npi), pacId: one(g.pacId), enrollmentId: one(g.enrollmentId), name: one(g.name), state: one(g.state), total: g.total });
        return null;
      });
    lists.push(list);
    log(`group list ${lists.length}: ${list.length} links of billing clinicians (${[...kinds].map(([k, n]) => `${k} ${n}`).join(", ")}), memory ${Math.round(process.memoryUsage().heapUsed / 1e6)} MB`);
  }
  const { later, members } = await laterLinks(billedIn);

  // One lookup gives every group's NPI, and the name and id of groups found only in the later file.
  const ids = [...new Set([...lists.flat().map((r) => r.enrollmentId), ...later.map((l) => l.to)])];
  const batches = Array.from({ length: Math.ceil(ids.length / API_MAX_IN) }, (_, i) => ids.slice(i * API_MAX_IN, (i + 1) * API_MAX_IN));
  const enrollment = new Map<string, { pacId: string; name: string; state: string; npis: Set<string> }>();
  await inParallel(batches, 4, async (batch) => {
    const q = apiQuery({ in: { ENRLMT_ID: batch } }, ["ENRLMT_ID", "NPI", "PECOS_ASCT_CNTL_ID", "ORG_NAME", "FIRST_NAME", "LAST_NAME", "STATE_CD"]);
    q.set("size", String(API_MAX_ROWS));
    for (const r of asRows(await getJson(dataUrl(ENROLLMENT_SOURCE.uuid, q)))) {
      const id = str(r, "ENRLMT_ID"), npi = str(r, "NPI");
      const e = enrollment.get(id) ?? { pacId: String(Number(str(r, "PECOS_ASCT_CNTL_ID"))), name: str(r, "ORG_NAME") || `${str(r, "FIRST_NAME")} ${str(r, "LAST_NAME")}`.trim(), state: str(r, "STATE_CD"), npis: new Set<string>() };
      if (/^\d{10}$/.test(npi)) e.npis.add(npi);
      enrollment.set(id, e);
    }
  });
  const links = buildLinks(lists, later.flatMap(({ npi, to }) => {
    const e = enrollment.get(to);
    return e ? [{ npi, pacId: e.pacId, enrollmentId: to, name: e.name, state: e.state, total: 1 }] : [];
  }), billedIn);

  const describe = (label: string, npis: Set<string>) => log(`group links: ${label}: ${npis.size} clinicians, ${(100 * [...npis].reduce((s, n) => s + billers.get(n)!.services, 0) / total).toFixed(1)}% of services`);
  const npis = (f: (c: (typeof links.clinicians)[number]) => boolean) => new Set(links.clinicians.filter(f).map((c) => c.npi));
  const linked = npis(() => true);
  describe("one group, 2024 lists", npis((c) => c.sole && c.basis === 2024));
  describe("one group, 2026 file", npis((c) => c.sole && c.basis === 2026));
  describe("unclear", npis((c) => !c.sole));
  describe("no group on file", new Set([...billers.keys()].filter((n) => !linked.has(n))));
  log(`group links: the 2026 file names the same group for ${links.check.same} of ${links.check.compared} clinicians with one certain group in 2024, so it was ${links.usedLater ? "used" : "not used"} to fill gaps`);
  if (!links.clinicians.some((c) => c.sole)) throw new Error("No clinician has a single group, so the group files were misread");

  const specialties = new Map(links.practices.map((p) => {
    const sum = new Map<string, number>();
    for (const id of p.enrollmentIds) for (const [type, n] of members.get(id) ?? []) sum.set(type, (sum.get(type) ?? 0) + n);
    return [p.pacId, groupSpecialty(sum)];
  }));
  log(`group specialties: ${[...Map.groupBy(specialties.values(), (x) => x || "other or mixed")].map(([k, l]) => `${k} ${l.length}`).join(", ")}`);
  return { links, specialties, enrollment };
})());

/** Bytes one link takes with its two indexes, measured on the live table. */
const LINK_BYTES = 94, MAX_LINKS = 1_190_000;
async function loadGroups(db: Client): Promise<number> {
  const { billers } = await allBilling(), { links, specialties, enrollment } = await allLinks();
  log(`group links: ${links.clinicians.length}, about ${Math.round((links.clinicians.length * LINK_BYTES) / 1e6)} MB`);
  if (links.clinicians.length > MAX_LINKS) throw new Error("The group links are too large for the storage budget");
  const cities = new Map<string, Map<string, number>>();
  for (const c of links.clinicians) {
    const m = cities.get(c.pacId) ?? new Map<string, number>(), city = billers.get(c.npi)!.city;
    cities.set(c.pacId, m.set(city, (m.get(city) ?? 0) + (c.sole ? 1000 : 1)));
  }
  const practices = links.practices.map((p) => ({
    ...p, city: [...(cities.get(p.pacId) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "",
    npis: [...new Set(p.enrollmentIds.flatMap((id) => [...(enrollment.get(id)?.npis ?? [])]))].sort(),
  }));
  log(`group links: ${practices.length} groups, ${practices.filter((p) => p.npis.length).length} with an NPI`);
  await db.query("TRUNCATE practice, practice_clinician, coding_solo");
  for (let i = 0; i < practices.length; i += 5000) {
    const b = practices.slice(i, i + 5000);
    await db.query(
      `INSERT INTO practice (pac_id, name, states, npis, city, specialty)
       SELECT p, n, string_to_array(s, ','), string_to_array(i, ','), c, x FROM unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) t(p, n, s, i, c, x)`,
      [b.map((p) => p.pacId), b.map((p) => p.name), b.map((p) => p.states.join(",")), b.map((p) => p.npis.join(",")), b.map((p) => p.city), b.map((p) => specialties.get(p.pacId) ?? "")]);
  }
  await insertAll(db, "practice_clinician", { npi: "bigint", pac_id: "bigint", sole: "boolean", basis: "smallint" }, links.clinicians.map((c) => [c.npi, c.pacId, c.sole, c.basis]));
  const linked = new Set(links.clinicians.map((c) => c.npi));
  await insertAll(db, "coding_solo", { npi: "bigint", name: "text", city: "text", organization: "boolean" },
    [...billers].filter(([npi]) => !linked.has(npi)).map(([npi, b]) => [npi, b.name, b.city, b.organization]));
  return links.clinicians.length;
}

/** One-time lookup of CMS's January group lists, for yearly teams. */
async function listSnapshots() {
  const all = ((await (await fetch("https://data.cms.gov/data.json", { signal: AbortSignal.timeout(120_000) })).json()) as { dataset: { title: string; distribution?: { title?: string; accessURL?: string }[] }[] }).dataset;
  for (const d of all.filter((x) => /Clinic Group Practice Reassignment/i.test(x.title)))
    for (const x of d.distribution ?? []) if (/202\d-(01|02|12)/.test(x.title ?? "") && x.accessURL) log(`snapshot ${x.title}: ${x.accessURL}`);
}

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (!url) {
    if (deploy) return log("DATABASE_URL_UNPOOLED is not set, so database setup was skipped");
    throw new Error("Set DATABASE_URL_UNPOOLED in .env.local first (see .env.example)");
  }
  const db = new Client({ connectionString: secureUrl(url) });
  await db.connect();
  let failed = 0, registry = false;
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
    if (deploy && process.env.VERCEL_ENV === "production") await listSnapshots().catch((e) => console.error("[db] snapshot list:", e instanceof Error ? e.message : e));
    if (deploy && process.env.VERCEL_ENV !== "production") return log("not a production build, so data loading was skipped");

    const jobs: [Parameters<typeof loadOnce>[1], () => Promise<number>][] = [
      ...PFS_SOURCES.map((s): (typeof jobs)[number] => [
        { dataset: `Physician Fee Schedule ${s.quarter}`, version: s.version, url: s.url, rev: PFS_LOADER_REV }, () => loadPfs(db, s)]),
      [{ dataset: "ZIP Code to Carrier Locality", version: ZIP_SOURCE.version, url: ZIP_SOURCE.url, rev: ZIP_LOADER_REV }, () => loadZips(db)],
      [{ dataset: "Physician/Supplier Procedure Summary", version: PSPS_SOURCE.version, url: PSPS_SOURCE.url, uuid: PSPS_SOURCE.uuid, tables: ["psps_summary"] }, () => loadPsps(db)],
      [{ ...CODING_SOURCE, rev: CODING_LOADER_REV }, () => loadCoding(db)],
      [{ dataset: GROUP_SOURCE.dataset, version: GROUP_SOURCE.version, url: GROUP_SOURCE.url, uuid: GROUP_SOURCE.snapshots[1], rev: CODING_LOADER_REV, tables: ["practice_clinician"] }, () => loadGroups(db)],
    ];
    for (const [source, load] of jobs) {
      try {
        await loadOnce(db, source, load);
      } catch (e) {
        failed++;
        console.error(`[db] FAILED ${source.dataset}:`, e instanceof Error ? e.message : e);
      }
    }
    // Databases filled before this table existed get it from the rows they already have.
    if ((await db.query("SELECT 1 FROM coding_total LIMIT 1")).rowCount === 0) await sumCoding(db);
    // The weekly job keeps the registry fresh. A build loads it only the first time, or when the rules change.
    registry = (await db.query("SELECT 1 FROM sync_metadata WHERE dataset_name = $1 AND loader_rev = $2", [REGISTRY_DATASET, REGISTRY_REV])).rowCount === 0;
    const { rows } = await db.query("SELECT pg_size_pretty(pg_database_size(current_database())) AS size");
    log(`database size: ${rows[0].size}`);
  } finally {
    await db.end();
  }
  billing = linking = undefined; // the registry job needs the memory
  seen.clear();
  if (registry) {
    try { await syncRegistry(url); } catch (e) {
      failed++;
      console.error("[db] FAILED NPI registry:", e instanceof Error ? e.message : e);
    }
  }
  if (failed && !deploy) process.exitCode = 1;
}

main().catch((e) => {
  console.error("[db]", e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
