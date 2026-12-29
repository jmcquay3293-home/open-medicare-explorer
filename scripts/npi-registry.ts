/**
 * Finds outpatient practices that registered since 2025, or added a location,
 * in the national NPI registry. Rebuilt in full on every run from CMS's monthly
 * file plus the weekly files since, so a missed week repairs itself.
 *
 *   npm run sync:npi
 */
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { Client } from "pg";
import yauzl from "yauzl";
import { secureUrl } from "../lib/connection";
import { classify, linker, sizeOwner, type OwnerSize } from "../lib/prospects/classify";
import { coveredTo, findFiles, NPPES_PAGE } from "../lib/prospects/files";
import { placeKey, placeReader, registryReader, type Org, type Person, type Place } from "../lib/prospects/registry";
import { ANY_SPECIALTY } from "../lib/prospects/specialties";

export const REGISTRY_DATASET = "New and growing practices (NPI registry)";
/** Raise this when the matching rules change, so the next build works them out again. */
export const REGISTRY_REV = 3;
export const SINCE = "2025-01-01";
const log = (m: string) => console.log(`[npi] ${m}`);

async function save(url: string, path: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20 * 60_000) });
      if (!res.ok || !res.body) throw new Error(`${url} answered ${res.status}`);
      await pipeline(Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(path));
      const want = Number(res.headers.get("content-length") ?? 0), { size } = await (await import("node:fs/promises")).stat(path);
      if (want && size !== want) throw new Error(`${url}: got ${size} of ${want} bytes`);
      return size;
    } catch (e) {
      if (attempt === 3) throw e;
      log(`trying again: ${e instanceof Error ? e.message : e}`);
    }
  }
}

/** Streams the lines of the files in a ZIP that `pick` wants. The registry is about 11 GB unzipped, so it never sits in memory. */
async function readZip(path: string, pick: (name: string) => ((line: string) => void) | null) {
  const zip = await yauzl.openPromise(path);
  try {
    for await (const entry of zip.eachEntry()) {
      const onLine = pick(entry.fileName);
      if (!onLine) continue;
      const stream = await zip.openReadStreamPromise(entry);
      stream.setEncoding("utf8");
      let rest = "";
      for await (const chunk of stream as AsyncIterable<string>) {
        const lines = (rest + chunk).split("\n");
        rest = lines.pop()!;
        for (const l of lines) if (l) onLine(l);
      }
      if (rest.trim()) onLine(rest);
    }
  } finally { zip.close(); }
}

interface Batch { orgs: Map<string, Org>; people: Map<string, Person>; places: Map<string, Place[]>; seen: Set<string> | null; lines: number; to: string }

async function readFile(path: string, skip: Set<string>, remember: boolean): Promise<Batch> {
  const b: Batch = { orgs: new Map(), people: new Map(), places: new Map(), seen: remember ? new Set() : null, lines: 0, to: "" };
  await readZip(path, (name) => {
    if (/fileheader/i.test(name)) return null;
    if (/^npidata_pfile_.*\.csv$/i.test(name)) {
      b.to = coveredTo(name);
      let read: ReturnType<typeof registryReader> | null = null;
      return (line) => {
        if (!read) { read = registryReader(line); return; }
        b.lines++;
        const npi = line.slice(1, 11);
        if (!/^\d{10}$/.test(npi) || line[0] !== '"') throw new Error(`Unexpected registry line: ${line.slice(0, 40)}`);
        b.seen?.add(npi);
        if (skip.has(npi) || !ANY_SPECIALTY.test(line)) return;
        const r = read(line);
        if (!r) return;
        if ("org" in r) b.orgs.set(npi, r.org); else if (r.person.place) b.people.set(npi, r.person);
      };
    }
    if (/^pl_pfile_.*\.csv$/i.test(name)) {
      let read: ReturnType<typeof placeReader> | null = null;
      return (line) => {
        if (!read) { read = placeReader(line); return; }
        const npi = line.slice(1, 11);
        if (skip.has(npi)) return;
        const p = read(line);
        if (p.street) { const l = b.places.get(npi); if (l) l.push(p); else b.places.set(npi, [p]); }
      };
    }
    return null;
  });
  if (!b.to || b.lines === 0) throw new Error(`${path} has no registry data file`);
  return b;
}

/** Connects only to store the result: Neon drops connections that sit idle while the big file is read. */
export async function syncRegistry(databaseUrl: string): Promise<number> {
  const page = await fetch(NPPES_PAGE, { signal: AbortSignal.timeout(60_000) });
  if (!page.ok) throw new Error(`${NPPES_PAGE} answered ${page.status}`);
  const files = findFiles(await page.text());
  const dir = await mkdtemp(join(tmpdir(), "npi-"));
  try {
    const started = Date.now(), monthPath = join(dir, "month.zip");
    log(`${files.monthly.split("/").pop()}: ${await save(files.monthly, monthPath)} bytes`);
    // Newest first: once a week has a record, every older copy of it is ignored.
    const skip = new Set<string>(), batches: Batch[] = [];
    for (const w of [...files.weekly].reverse()) {
      const path = join(dir, "week.zip");
      await save(w.url, path);
      const b = await readFile(path, skip, true);
      for (const n of b.seen!) skip.add(n);
      batches.push(b);
      log(`week ${w.from} to ${w.to}: ${b.lines} records, ${b.orgs.size} practices we follow`);
    }
    const month = await readFile(monthPath, skip, false);
    if (month.lines < 8_000_000 && !process.env.NPI_TEST) throw new Error(`The monthly file has only ${month.lines} records`);
    batches.push(month);
    log(`month to ${month.to}: ${month.lines} records, ${month.orgs.size} practices and ${month.people.size} clinicians we follow, ${Math.round((Date.now() - started) / 1000)}s`);

    const orgs = new Map(batches.flatMap((b) => [...b.orgs])), places = new Map(batches.flatMap((b) => [...b.places]));
    const nearby = new Map<string, number>();
    for (const b of batches) for (const p of b.people.values()) { const k = `${p.place}|${p.specialty}`; nearby.set(k, (nearby.get(k) ?? 0) + 1); }
    const extra = (npi: string) => (places.get(npi) ?? []).map((p) => placeKey(p.street, p.zip));
    const links = linker([...orgs.values()]), verdicts = classify([...orgs.values()], SINCE, links, extra);
    const asOf = batches.map((b) => b.to).sort().at(-1)!;
    const db = new Client({ connectionString: secureUrl(databaseUrl) });
    await db.connect();
    try {
      await db.query("SELECT pg_advisory_lock(726354)"); // shared with db-setup.ts
      await store(db, orgs, places, nearby, verdicts, links, asOf, files.monthly);
    } finally { await db.end(); }
    return verdicts.size;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

async function store(db: Client, orgs: Map<string, Org>, places: Map<string, Place[]>, nearby: Map<string, number>, verdicts: ReturnType<typeof classify>, links: ReturnType<typeof linker>, asOf: string, url: string) {
  const tally: Record<string, number> = {};
  for (const v of verdicts.values()) tally[v.kind] = (tally[v.kind] ?? 0) + 1;
  await db.query("BEGIN");
  try {
    // Compare extra locations with the last run. The first run only takes note of them.
    const { rows: old } = await db.query<{ npi: string; keys: string[] }>("SELECT npi::text, keys FROM org_location");
    const { rows: [last] } = await db.query<{ v: string | null }>("SELECT source_version AS v FROM sync_metadata WHERE dataset_name = $1", [REGISTRY_DATASET]);
    const before = new Map(old.map((r) => [r.npi, new Set(r.keys)])), added: Place[] = [], snap: { npi: string; keys: string[] }[] = [];
    for (const [npi, list] of places) {
      const org = orgs.get(npi);
      if (!org) continue;
      const own = placeKey(org.street, org.zip), fresh = new Map(list.map((p) => [placeKey(p.street, p.zip), p]));
      fresh.delete(""); fresh.delete(own);
      if (fresh.size) snap.push({ npi, keys: [...fresh.keys()] });
      if (old.length && last?.v && org.enumerated < last.v) for (const [k, p] of fresh) if (!before.get(npi)?.has(k)) added.push(p);
    }
    await db.query("TRUNCATE org_location");
    for (let i = 0; i < snap.length; i += 5000) {
      const b = snap.slice(i, i + 5000);
      await db.query("INSERT INTO org_location SELECT n, string_to_array(k, E'\\n') FROM unnest($1::bigint[], $2::text[]) t(n, k)", [b.map((x) => x.npi), b.map((x) => x.keys.join("\n"))]);
    }
    for (const p of added)
      await db.query("INSERT INTO prospect_location (npi, street, city, state, zip, phone, first_seen) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING", [p.npi, p.street, p.city, p.state, p.zip, p.phone, asOf]);

    const { rows: events } = await db.query<{ npi: string }>("SELECT DISTINCT npi::text FROM prospect_location");
    const rows = [...new Set([...verdicts.keys(), ...events.map((e) => e.npi)])].flatMap((n) => { const o = orgs.get(n); return o ? [o] : []; });

    // Which therapists CMS ties to each group NPI.
    const { rows: groups } = await db.query<{ npi: string; pac: string }>("SELECT unnest(npis) AS npi, pac_id::text AS pac FROM practice");
    const { rows: ties } = await db.query<{ pac: string; npis: string[] }>("SELECT pac_id::text AS pac, array_agg(npi::text) AS npis FROM practice_clinician GROUP BY pac_id");
    const pacsOf = new Map<string, string[]>(), therapistsOf = new Map(ties.map((t) => [t.pac, t.npis]));
    for (const g of groups) pacsOf.set(g.npi, [...(pacsOf.get(g.npi) ?? []), g.pac]);
    const medicareOf = (npis: string[]) => {
      const pacs = new Set(npis.flatMap((n) => pacsOf.get(n) ?? []));
      return pacs.size === 0 ? null : new Set([...pacs].flatMap((p) => therapistsOf.get(p) ?? [])).size;
    };
    const extra = (npi: string) => (places.get(npi) ?? []).map((p) => placeKey(p.street, p.zip));
    const sizes = new Map<string, OwnerSize>(rows.map((o) => [o.npi, sizeOwner(o, links(o), extra, (place, sp) => nearby.get(`${place}|${sp}`) ?? 0, medicareOf)]));
    const known = [...sizes.values()].filter((x) => x.size !== null).length;
    log(`owner size known for ${known} of ${rows.length}, ${[...sizes.values()].filter((x) => x.medicare !== null).length} with Medicare data`);

    await db.query("TRUNCATE prospect_org");
    const cols: [string, string, (o: Org) => string | number | null][] = [
      ["npi", "bigint", (o) => o.npi], ["name", "text", (o) => o.name], ["dba", "text", (o) => o.dba], ["specialty", "text", (o) => o.specialty],
      ["street", "text", (o) => [o.street, o.street2].filter(Boolean).join(", ")], ["city", "text", (o) => o.city], ["state", "text", (o) => o.state], ["zip", "text", (o) => o.zip], ["phone", "text", (o) => o.phone],
      ["official", "text", (o) => o.official], ["title", "text", (o) => o.title], ["official_phone", "text", (o) => o.officialPhone],
      ["enumerated", "date", (o) => o.enumerated || null],
      ["kind", "text", (o) => verdicts.get(o.npi)?.kind ?? "expanding"], ["reason", "text", (o) => verdicts.get(o.npi)?.reason ?? "Added a practice location"],
      ["nearby", "integer", (o) => nearby.get(`${placeKey(o.street, o.zip)}|${o.specialty}`) ?? 0],
      ["owner_clinicians", "integer", (o) => sizes.get(o.npi)!.clinicians], ["owner_sites", "integer", (o) => sizes.get(o.npi)!.sites],
      ["medicare", "integer", (o) => sizes.get(o.npi)!.medicare], ["possible", "integer", (o) => sizes.get(o.npi)!.possible], ["size", "integer", (o) => sizes.get(o.npi)!.size],
    ];
    for (let i = 0; i < rows.length; i += 5000) {
      const b = rows.slice(i, i + 5000);
      await db.query(`INSERT INTO prospect_org (${cols.map((c) => c[0])}) SELECT * FROM unnest(${cols.map((c, k) => `$${k + 1}::${c[1]}[]`)})`, cols.map((c) => b.map(c[2])));
    }
    await db.query(
      `INSERT INTO sync_metadata (dataset_name, source_version, source_url, row_count, loader_rev, last_checked_at, last_updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())
       ON CONFLICT (dataset_name) DO UPDATE SET source_version = $2, source_url = $3, row_count = $4, loader_rev = $5, last_checked_at = now(), last_updated_at = now()`,
      [REGISTRY_DATASET, asOf, url, rows.length, REGISTRY_REV]);
    await db.query("COMMIT");
    log(`through ${asOf}: ${rows.length} practices stored (${Object.entries(tally).map(([k, n]) => `${k} ${n}`).join(", ")}), ${added.length} added locations, ${snap.length} practices with extra locations`);
  } catch (e) { await db.query("ROLLBACK"); throw e; }
}

async function main() {
  for (const f of [".env.local", ".env"]) { try { process.loadEnvFile(f); } catch { /* no such file */ } }
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error("DATABASE_URL_UNPOOLED is not set");
  await syncRegistry(url);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => { console.error("[npi]", e instanceof Error ? e.message : e); process.exitCode = 1; });
