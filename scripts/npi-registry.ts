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
import { professionById } from "../lib/coding/professions";
import { matchNewcomers } from "../lib/prospects/newcomers";
import { APP, buildOwners, RECENT_DAYS, SIZE, type Owner } from "../lib/prospects/owners";
import { placeKey, unitOf, placeReader, registryReader, type Org, type Person, type Place } from "../lib/prospects/registry";
import { clinicOf, ANY_SPECIALTY } from "../lib/prospects/specialties";

export const REGISTRY_DATASET = "New and growing practices (NPI registry)";
/** Raise this when the matching rules change, so the next build works them out again. */
export const REGISTRY_REV = 14;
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

/** `others`: groups from our Medicare data whose main specialty is not one we follow. */
interface Batch { others: Map<string, Org>; orgs: Map<string, Org>; people: Map<string, Person>; places: Map<string, Place[]>; seen: Set<string> | null; lines: number; to: string }

async function readFile(path: string, skip: Set<string>, remember: boolean, want: Set<string>): Promise<Batch> {
  const b: Batch = { others: new Map(), orgs: new Map(), people: new Map(), places: new Map(), seen: remember ? new Set() : null, lines: 0, to: "" };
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
        const wanted = want.has(npi);
        if (skip.has(npi) || (!wanted && !ANY_SPECIALTY.test(line))) return;
        const r = read(line, wanted);
        if (!r) return;
        if ("org" in r) (r.org.specialty ? b.orgs : b.others).set(npi, r.org); else if (r.person.place) b.people.set(npi, r.person);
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
  const want = await withDb(databaseUrl, async (db) => new Set((await db.query<{ n: string }>("SELECT DISTINCT unnest(npis) AS n FROM practice")).rows.map((r) => r.n)));
  const dir = await mkdtemp(join(tmpdir(), "npi-"));
  try {
    const started = Date.now(), monthPath = join(dir, "month.zip");
    log(`${files.monthly.split("/").pop()}: ${await save(files.monthly, monthPath)} bytes`);
    // Newest first: once a week has a record, every older copy of it is ignored.
    const skip = new Set<string>(), batches: Batch[] = [];
    for (const w of [...files.weekly].reverse()) {
      const path = join(dir, "week.zip");
      await save(w.url, path);
      const b = await readFile(path, skip, true, want);
      for (const n of b.seen!) skip.add(n);
      batches.push(b);
      log(`week ${w.from} to ${w.to}: ${b.lines} records, ${b.orgs.size} practices we follow`);
    }
    const month = await readFile(monthPath, skip, false, want);
    if (month.lines < 8_000_000 && !process.env.NPI_TEST) throw new Error(`The monthly file has only ${month.lines} records`);
    batches.push(month);
    log(`month to ${month.to}: ${month.lines} records, ${month.orgs.size} practices and ${month.people.size} clinicians we follow, ${Math.round((Date.now() - started) / 1000)}s`);

    const orgs = new Map(batches.flatMap((b) => [...b.orgs])), places = new Map(batches.flatMap((b) => [...b.places]));
    const nearby = new Map<string, number>();
    for (const b of batches) for (const p of b.people.values()) { const k = `${p.place}|${p.specialty}`; nearby.set(k, (nearby.get(k) ?? 0) + 1); }
    const extra = (npi: string) => (places.get(npi) ?? []).map((p) => placeKey(p.street, p.zip));
    // The earliest date a clinician of each kind of clinic is known to have listed a phone number.
    const listed = new Map<string, string>();
    for (const b of batches) for (const p of b.people.values()) {
      const k = `${p.phone}|${clinicOf(p.specialty)?.id}`;
      if (p.phone && p.updated && p.updated < (listed.get(k) ?? "9")) listed.set(k, p.updated);
    }
    // Clinicians by address, to spot a "new" practice where several already worked. Suites must agree.
    const at = new Map<string, Person[]>();
    for (const b of batches) for (const p of b.people.values()) { const k = `${p.place}|${clinicOf(p.specialty)?.id}`, l = at.get(k); if (l) l.push(p); else at.set(k, [p]); }
    const longHere = (o: Org, before: string) => {
      const unit = unitOf(`${o.street} ${o.street2}`);
      return (at.get(`${placeKey(o.street, o.zip)}|${clinicOf(o.specialty)?.id}`) ?? []).filter((p) => p.unit === unit && p.updated && p.updated <= before).length;
    };
    const links = linker([...orgs.values()]), verdicts = classify([...orgs.values()], SINCE, links, extra, (o) => listed.get(`${o.phone}|${clinicOf(o.specialty)?.id}`) ?? null, longHere);
    const asOf = batches.map((b) => b.to).sort().at(-1)!;
    const others = new Map(batches.flatMap((b) => [...b.others]));
    await withDb(databaseUrl, async (db) => {
      await db.query("SELECT pg_advisory_lock(726354)"); // shared with db-setup.ts
      await store(db, orgs, others, new Map(batches.flatMap((b) => [...b.people])), places, nearby, verdicts, links, asOf, files.monthly);
    });
    return verdicts.size;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

async function withDb<T>(url: string, work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: secureUrl(url) });
  await db.connect();
  try { return await work(db); } finally { await db.end(); }
}

async function store(db: Client, orgs: Map<string, Org>, others: Map<string, Org>, people: Map<string, Person>, places: Map<string, Place[]>, nearby: Map<string, number>, verdicts: ReturnType<typeof classify>, links: ReturnType<typeof linker>, asOf: string, url: string) {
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
    const { rows: ties } = await db.query<{ pac: string; npis: string[]; sole: boolean[] }>("SELECT pac_id::text AS pac, array_agg(npi::text ORDER BY npi) AS npis, array_agg(sole ORDER BY npi) AS sole FROM practice_clinician GROUP BY pac_id");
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
    const owners = await storeOwners(db, new Map([...orgs, ...others]), people, places, ties, (npi) => verdicts.get(npi)?.kind === "expanding", new Date(Date.parse(asOf) - RECENT_DAYS * 86_400_000).toISOString().slice(0, 10));
    await db.query(
      `INSERT INTO sync_metadata (dataset_name, source_version, source_url, row_count, loader_rev, last_checked_at, last_updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())
       ON CONFLICT (dataset_name) DO UPDATE SET source_version = $2, source_url = $3, row_count = $4, loader_rev = $5, last_checked_at = now(), last_updated_at = now()`,
      [REGISTRY_DATASET, asOf, url, rows.length, REGISTRY_REV]);
    await db.query("COMMIT");
    log(`through ${asOf}: ${rows.length} practices stored (${Object.entries(tally).map(([k, n]) => `${k} ${n}`).join(", ")}), ${added.length} added locations, ${snap.length} practices with extra locations, ${owners} established owners`);
  } catch (e) { await db.query("ROLLBACK"); throw e; }
}

async function storeOwners(db: Client, orgs: Map<string, Org>, people: Map<string, Person>, places: Map<string, Place[]>, ties: { pac: string; npis: string[]; sole: boolean[] }[], growing: (npi: string) => boolean, since: string): Promise<number> {
  const { rows: names } = await db.query<{ pac: string; name: string; states: string[]; npis: string[] }>("SELECT pac_id::text AS pac, name, states, npis FROM practice");
  const { rows: billed } = await db.query<{ npi: string; specialty: string; services: number }>(
    "SELECT u.npi::text, (array_agg(c.profession ORDER BY u.s DESC))[1] AS specialty, sum(u.s::float8) AS services FROM coding_use c, unnest(c.npis, c.services) u(npi, s) GROUP BY u.npi");
  const tied = new Map(ties.map((t) => [t.pac, t.npis.map((npi, i) => ({ npi, sole: t.sole[i] }))]));
  const owners = buildOwners(names.map((g) => ({ ...g, clinicians: tied.get(g.pac) ?? [] })), orgs, new Map(billed.map((b) => [b.npi, professionById(b.specialty)?.kind === "advanced" ? { ...b, specialty: APP } : b])),
    (npi) => (places.get(npi) ?? []).map((p) => ({ place: placeKey(p.street, p.zip), city: p.city, state: p.state, phone: p.phone })), growing, (npi) => people.get(npi), [...people.values()].filter((p) => p.enumerated >= since));
  await db.query("TRUNCATE established_owner");
  const list = (v: string[]) => v.join("\n");
  const cols: [string, string, (o: Owner) => string | number | null][] = [
    ["id", "bigint", (o) => o.id], ["name", "text", (o) => o.name], ["dba", "text", (o) => o.dba], ["type", "text", (o) => o.type], ["specialty", "text", (o) => o.specialty],
    ["mix", "jsonb", (o) => JSON.stringify(o.mix)], ["clinicians", "integer", (o) => o.clinicians], ["placed", "integer", (o) => o.placed], ["services", "bigint", (o) => Math.round(o.services)],
    ["offices", "integer", (o) => o.offices], ["offices_possible", "integer", (o) => o.possible], ["joined_possible", "integer", (o) => o.joinedPossible], ["entities", "integer", (o) => o.entities], ["street", "text", (o) => o.street], ["city", "text", (o) => o.city], ["state", "text", (o) => o.state], ["zip", "text", (o) => o.zip],
    ["phone", "text", (o) => o.phone], ["official", "text", (o) => o.official], ["title", "text", (o) => o.title], ["official_phone", "text", (o) => o.officialPhone],
    ["since", "integer", (o) => o.since], ["customer", "text", (o) => o.customer],
  ];
  const lists: [string, string, (o: Owner) => string[]][] = [["specialties", "text", (o) => o.specialties], ["states", "text", (o) => o.states], ["cities", "text", (o) => o.cities], ["fit", "text", (o) => o.fit], ["joined", "text", (o) => o.joined], ["pacs", "bigint", (o) => o.pacs]];
  for (let i = 0; i < owners.length; i += 4000) {
    const b = owners.slice(i, i + 4000), names = [...cols.map((c) => c[0]), ...lists.map((c) => c[0])];
    // Lists of lists cannot go through unnest, so they travel as text.
    await db.query(`INSERT INTO established_owner (${names}) SELECT ${[...cols.map((c) => c[0]), ...lists.map(([n, t]) => `string_to_array(${n}, E'\\n')::${t}[]`)]}
      FROM unnest(${[...cols.map((c, k) => `$${k + 1}::${c[1]}[]`), ...lists.map((_, k) => `$${cols.length + k + 1}::text[]`)]}) t(${names})`,
      [...cols.map((c) => b.map(c[2])), ...lists.map((c) => b.map((o) => list(c[2](o))))]);
  }
  const recent = [...people.values()].filter((p) => p.enumerated >= since), found = matchNewcomers(recent, orgs, owners, (npi) => (places.get(npi) ?? []).map((p) => ({ place: placeKey(p.street, p.zip), phone: p.phone })));
  await db.query("TRUNCATE recent_clinician");
  for (let i = 0; i < recent.length; i += 5000) {
    const b = recent.slice(i, i + 5000), at = b.map((p) => found.get(p.npi));
    await db.query("INSERT INTO recent_clinician SELECT * FROM unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::date[], $6::text[], $7::bigint[], $8::bigint[], $9::boolean[], $10::boolean[])",
      [b.map((p) => p.npi), b.map((p) => p.specialty), b.map((p) => p.city), b.map((p) => p.state), b.map((p) => p.enumerated), at.map((x) => x?.name ?? ""), at.map((x) => x?.npi ?? null), at.map((x) => x?.owner ?? null), at.map((x) => x?.sure ?? false), at.map((x) => x?.institution ?? false)]);
  }
  log(`new clinicians since ${since}: ${recent.length}, ${[...found.values()].filter((x) => x.sure).length} matched to a practice by phone and ${[...found.values()].filter((x) => !x.sure).length} by address only`);
  const mid = owners.filter((o) => o.clinicians >= SIZE[0] && o.clinicians <= SIZE[1]);
  const tally = (l: Owner[]) => [...Map.groupBy(l, (o) => o.type)].map(([t, x]) => `${t} ${x.length}`).join(", ");
  log(`established: ${owners.length} owners from ${names.length} groups; ${mid.length} with ${SIZE.join(" to ")} clinicians (${tally(mid)}), ${owners.filter((o) => o.customer).length} possible Athelas customers`);
  log(`established: ${owners.filter((o) => o.type === "therapy" && o.offices >= 2).length} of ${owners.filter((o) => o.type === "therapy").length} therapy owners have two or more offices, ${owners.filter((o) => o.type === "therapy" && o.offices < 2 && o.possible > 0).length} more might`);
  log(`established: ${owners.filter((o) => o.joined.length).length} owners with clinicians registered since ${since} under their phone number, ${owners.filter((o) => !o.joined.length && o.joinedPossible).length} more by address only`);
  log(`established: most joined: ${[...owners].sort((a, b) => b.entities - a.entities).slice(0, 15).map((o) => `${o.name} ${o.entities}`).join("; ")}`);
  return owners.length;
}

async function main() {
  for (const f of [".env.local", ".env"]) { try { process.loadEnvFile(f); } catch { /* no such file */ } }
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error("DATABASE_URL_UNPOOLED is not set");
  await syncRegistry(url);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => { console.error("[npi]", e instanceof Error ? e.message : e); process.exitCode = 1; });
