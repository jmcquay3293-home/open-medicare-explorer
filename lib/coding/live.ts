import "server-only";
import { apiQuery, API_MAX_IN, asRows, dataUrl, type Filters, type RawRow } from "../cms/data-api";
import { PROVIDER_YEARS, TEAM_YEARS } from "../cms/sources";
import { CODING_COLUMNS, GROUP_COLUMNS, toCodingRow, toGroupRow, type NamedRow } from "./rows";
import { buildLinks, type GroupRow } from "./stats";

const PAGE = 2000; // keeps each answer small enough for the 2 MB cache limit

async function readAll<T>(uuid: string, filters: Filters, columns: readonly string[], shape: (r: RawRow) => T): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; offset < 40_000; offset += PAGE) {
    const q = apiQuery(filters, columns);
    q.set("size", String(PAGE)); q.set("offset", String(offset));
    const res = await fetch(dataUrl(uuid, q), { next: { revalidate: 86_400 }, signal: AbortSignal.timeout(25_000) });
    if (!res.ok) throw new Error(`data.cms.gov answered ${res.status}`);
    const rows = asRows(await res.json());
    for (const r of rows) out.push(shape(r));
    if (rows.length < PAGE) return out;
  }
  throw new Error("data.cms.gov returned more rows than one page can use");
}

/** If CMS ever ignored a filter, we would show the wrong people's billing. */
function verify<T>(rows: T[], ok: (r: T) => boolean): T[] {
  if (!rows.every(ok)) throw new Error("data.cms.gov returned rows that do not fit the request");
  return rows;
}

export async function clinicianRows(uuid: string, npi: string): Promise<NamedRow[]> {
  return verify(await readAll(uuid, { equals: { Rndrng_NPI: npi } }, CODING_COLUMNS, toCodingRow), (r) => r.npi === npi);
}

/** Reads rows for many NPIs, a hundred at a time. */
async function byNpi<T extends { npi: string }>(uuid: string, field: string, npis: string[], columns: readonly string[], shape: (r: RawRow) => T | null): Promise<T[]> {
  const batches = Array.from({ length: Math.ceil(npis.length / API_MAX_IN) }, (_, i) => npis.slice(i * API_MAX_IN, (i + 1) * API_MAX_IN));
  const want = new Set(npis), out: T[] = [];
  for (let i = 0; i < batches.length; i += 6)
    for (const rows of await Promise.all(batches.slice(i, i + 6).map((b) => readAll(uuid, { in: { [field]: b } }, columns, shape)))) for (const r of rows) if (r) out.push(r);
  return verify(out, (r) => want.has(r.npi));
}
export const rowsForNpis = (uuid: string, npis: string[]): Promise<NamedRow[]> => byNpi(uuid, "Rndrng_NPI", npis, CODING_COLUMNS, toCodingRow);

/** One entry per year. `rows` is null when CMS did not answer, which is not the same as no billing. */
const eachYear = (read: (uuid: string) => Promise<NamedRow[]>): Promise<{ year: number; rows: NamedRow[] | null }[]> =>
  Promise.all(PROVIDER_YEARS.map(async ({ year, uuid }) => {
    try { return { year, rows: await read(uuid) }; } catch (e) {
      console.error(`trend year ${year} failed`, e);
      return { year, rows: null };
    }
  }));
export const clinicianYears = (npi: string) => eachYear((uuid) => clinicianRows(uuid, npi));
export const npiYears = (npis: string[]) => eachYear((uuid) => rowsForNpis(uuid, npis));

export interface TeamYear { year: number; rows: NamedRow[] | null }
/**
 * What the practice's own team billed in each year. The team is worked out for
 * each year from CMS's lists of that time, by the same rules as 2024: only people
 * whose billing all went through this practice are counted. Null when the
 * practice is on none of the lists, or its team is too large to read at once.
 */
export async function teamYears(pac: string, max: number): Promise<TeamYear[] | null> {
  const uuids = [...new Set(TEAM_YEARS.flatMap((y) => y.lists))];
  const here = new Map(await Promise.all(uuids.map(async (u) => [u, verify((await readAll(u, { equals: { "Group PAC ID": pac } }, GROUP_COLUMNS, toGroupRow)).filter((r) => r !== null), (r) => r.pacId === pac)] as const)));
  const everyone = [...new Set([...here.values()].flat().map((r) => r.npi))];
  if (everyone.length === 0 || everyone.length > max) return null;
  // Their other groups decide whether all of their billing can be counted here.
  const full = new Map<string, GroupRow[]>(await Promise.all(uuids.map(async (u) => [u, await byNpi(u, "Individual NPI", everyone, GROUP_COLUMNS, toGroupRow)] as const)));
  return Promise.all(TEAM_YEARS.map(async ({ year, lists }) => {
    const npis = [...new Set(lists.flatMap((u) => here.get(u)!.map((r) => r.npi)))];
    try {
      const rows = npis.length ? await rowsForNpis(PROVIDER_YEARS.find((y) => y.year === year)!.uuid, npis) : [];
      const billedIn = new Map([...Map.groupBy(rows, (r) => r.npi)].map(([npi, own]) => [npi, new Set(own.map((r) => r.state))]));
      const team = new Set(buildLinks(lists.map((u) => full.get(u)!), [], billedIn).clinicians.filter((c) => c.sole && c.pacId === pac).map((c) => c.npi));
      return { year, rows: rows.filter((r) => team.has(r.npi)) };
    } catch (e) {
      console.error(`team year ${year} failed`, e);
      return { year, rows: null };
    }
  }));
}
