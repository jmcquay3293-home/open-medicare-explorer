import "server-only";
import { apiQuery, API_MAX_IN, asRows, dataUrl, type Filters } from "../cms/data-api";
import { PROVIDER_YEARS } from "../cms/sources";
import type { Profession } from "./professions";
import { CODING_COLUMNS, toCodingRow, type NamedRow } from "./rows";

const PAGE = 2000; // keeps each answer small enough for the 2 MB cache limit

async function readAll(uuid: string, filters: Filters): Promise<NamedRow[]> {
  const out: NamedRow[] = [];
  for (let offset = 0; offset < 40_000; offset += PAGE) {
    const q = apiQuery(filters, CODING_COLUMNS);
    q.set("size", String(PAGE)); q.set("offset", String(offset));
    const res = await fetch(dataUrl(uuid, q), { next: { revalidate: 86_400 }, signal: AbortSignal.timeout(25_000) });
    if (!res.ok) throw new Error(`data.cms.gov answered ${res.status}`);
    const rows = asRows(await res.json()).map(toCodingRow);
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
  throw new Error("data.cms.gov returned more rows than one page can use");
}

/** If CMS ever ignored a filter, we would show the wrong people's billing. */
function verify(rows: NamedRow[], ok: (r: NamedRow) => boolean): NamedRow[] {
  if (!rows.every(ok)) throw new Error("data.cms.gov returned rows that do not fit the request");
  return rows;
}

export async function clinicianRows(uuid: string, npi: string): Promise<NamedRow[]> {
  return verify(await readAll(uuid, { equals: { Rndrng_NPI: npi } }), (r) => r.npi === npi);
}

/** Every allied health row for one code, profession and state. */
export async function codeRows(uuid: string, p: Profession, state: string, code: string): Promise<NamedRow[]> {
  const rows = await readAll(uuid, { equals: { HCPCS_Cd: code, Rndrng_Prvdr_State_Abrvtn: state }, contains: { Rndrng_Prvdr_Type: p.match } });
  return verify(rows, (r) => r.code === code && r.state === state && r.type.toLowerCase().includes(p.match.toLowerCase()));
}

export async function rowsForNpis(uuid: string, npis: string[]): Promise<NamedRow[]> {
  const batches = Array.from({ length: Math.ceil(npis.length / API_MAX_IN) }, (_, i) => npis.slice(i * API_MAX_IN, (i + 1) * API_MAX_IN));
  const want = new Set(npis), out: NamedRow[] = [];
  for (let i = 0; i < batches.length; i += 6)
    for (const rows of await Promise.all(batches.slice(i, i + 6).map((b) => readAll(uuid, { in: { Rndrng_NPI: b } })))) out.push(...rows);
  return verify(out, (r) => want.has(r.npi));
}

/** One entry per year. `rows` is null when CMS did not answer, which is not the same as no billing. */
export const clinicianYears = (npi: string): Promise<{ year: number; rows: NamedRow[] | null }[]> =>
  Promise.all(PROVIDER_YEARS.map(async ({ year, uuid }) => {
    try { return { year, rows: await clinicianRows(uuid, npi) }; } catch (e) {
      console.error(`trend year ${year} failed`, e);
      return { year, rows: null };
    }
  }));
