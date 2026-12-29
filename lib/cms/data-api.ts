/** Shared pieces of the data.cms.gov API. No key needed. */
const BASE = "https://data.cms.gov/data-api/v1/dataset";
export const API_MAX_ROWS = 5000;
/** Keeps an IN request under the 8 KB that web servers accept for an address. */
export const API_MAX_IN = 100;

export type Filters = { equals?: Record<string, string>; contains?: Record<string, string>; in?: Record<string, string[]> };

export function apiQuery(f: Filters, columns?: readonly string[]): URLSearchParams {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f.equals ?? {})) q.set(`filter[${k}]`, v);
  let n = 0;
  const add = (path: string, operator: string, values: [string, string][]) => {
    const id = `filter[f${n++}][condition]`;
    q.set(`${id}[path]`, path); q.set(`${id}[operator]`, operator);
    for (const [suffix, v] of values) q.append(`${id}[value]${suffix}`, v);
  };
  for (const [k, v] of Object.entries(f.contains ?? {})) add(k, "CONTAINS", [["", v]]);
  for (const [k, v] of Object.entries(f.in ?? {})) {
    if (v.length === 0 || v.length > API_MAX_IN) throw new Error(`IN filter needs 1 to ${API_MAX_IN} values, got ${v.length}`);
    add(k, "IN", v.map((x) => ["[]", x]));
  }
  if (columns) q.set("column", columns.join(","));
  return q;
}

export type RawRow = Record<string, unknown>;
export const dataUrl = (uuid: string, q: URLSearchParams) => `${BASE}/${uuid}/data?${q}`;
export const statsUrl = (uuid: string, q: URLSearchParams) => `${BASE}/${uuid}/data/stats?${q}`;

export function asRows(body: unknown): RawRow[] {
  if (!Array.isArray(body)) throw new Error("data.cms.gov returned an unexpected answer");
  return body as RawRow[];
}

/** A blank must never become 0: that would turn a missing value into a real one. */
export function num(row: RawRow, field: string): number {
  const v = row[field];
  if (v === undefined || v === null || String(v).trim() === "" || !Number.isFinite(Number(v)))
    throw new Error(`data.cms.gov: ${field} is missing or not a number`);
  return Number(v);
}
export const str = (r: RawRow, f: string) => String(r[f] ?? "").trim();
