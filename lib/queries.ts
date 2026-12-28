import "server-only";
import { query } from "./db";
import type { PriceableRvu } from "./pfs/price";

export interface Release {
  source_version: string; effective_quarter: string; effective_from: string; effective_to: string;
  work_gpci_floor: string | null; adjustment_note: string | null;
}
export interface Rvu extends PriceableRvu {
  hcpcs_code: string; modifier: string; short_desc: string;
  non_fac_na: boolean; fac_na: boolean; bilat_ind: string; global_days: string; mult_ind: string;
}
export interface Locality {
  carrier: string; locality: string; state: string; locality_name: string;
  work_gpci: string; pe_gpci: string; mp_gpci: string;
}
export interface SyncRow {
  dataset_name: string; source_version: string | null; source_url: string | null; row_count: number | null;
  last_updated_at: Date | null;
}

/** Only releases whose rates are actually loaded. */
export const getReleases = () =>
  query<Release>(`SELECT source_version, effective_quarter, effective_from::text, effective_to::text,
      work_gpci_floor::text, adjustment_note
    FROM pfs_release r WHERE compare_year IS NULL AND EXISTS (SELECT 1 FROM pfs_rvu v WHERE v.source_version = r.source_version)
    ORDER BY effective_from`);

export const getRvus = (version: string, code: string) =>
  query<Rvu>("SELECT * FROM pfs_rvu WHERE source_version = $1 AND hcpcs_code = $2 ORDER BY modifier", [version, code]);

export const getLocalities = (version: string) =>
  query<Locality>("SELECT * FROM pfs_gpci WHERE source_version = $1 ORDER BY state, locality_name", [version]);

export const getZip = (zip: string) =>
  query<{ carrier: string; locality: string; needs_plus4: boolean }>("SELECT carrier, locality, needs_plus4 FROM zip_locality WHERE zip = $1", [zip]);

export interface Volume {
  data_year: number; submitted: number; denied: number; denied_hidden_max: number; hidden_rows: number; paid: number;
}

/** National totals. 26 and TC are priced as their own services, so they are counted apart. */
export async function getVolume(code: string, modifier: string): Promise<Volume | null> {
  const component = modifier === "26" || modifier === "TC";
  const rows = await query<Volume>(
    `SELECT data_year::int, sum(submitted_service_cnt)::float8 AS submitted, sum(denied_services_cnt)::float8 AS denied,
        sum(denied_hidden_max)::float8 AS denied_hidden_max, sum(hidden_volume_rows)::int AS hidden_rows,
        sum(nch_payment_amt)::float8 AS paid
     FROM psps_summary WHERE hcpcs_code = $1 AND ${component ? "modifier = $2" : "modifier NOT IN ('26', 'TC') AND $2::text IS NOT NULL"}
     GROUP BY data_year ORDER BY data_year DESC LIMIT 1`, [code, modifier]);
  return rows[0] ?? null;
}

export const getSyncRows = () =>
  query<SyncRow>("SELECT dataset_name, source_version, source_url, row_count, last_updated_at FROM sync_metadata ORDER BY dataset_name");

export interface CompareRelease { source_version: string; work_gpci_floor: string | null; early_cf: string | null }

/** The fee schedule for one year of provider data. */
export async function getCompareRelease(year: number): Promise<CompareRelease | null> {
  return (await query<CompareRelease>(
    `SELECT source_version, work_gpci_floor::text, early_cf::text FROM pfs_release r
     WHERE compare_year = $1 AND EXISTS (SELECT 1 FROM pfs_rvu v WHERE v.source_version = r.source_version)`, [year]))[0] ?? null;
}

export const getRvusForCodes = (version: string, codes: string[]) =>
  query<Rvu>("SELECT * FROM pfs_rvu WHERE source_version = $1 AND hcpcs_code = ANY($2)", [version, codes]);

/** Payment areas by ZIP. A ZIP that CMS's file does not know is simply absent. */
export async function getZipLocalities(version: string, zips: string[]): Promise<Map<string, Locality>> {
  const rows = await query<Locality & { zip: string }>(
    `SELECT z.zip, g.* FROM zip_locality z JOIN pfs_gpci g ON g.carrier = z.carrier AND g.locality = z.locality
     WHERE z.zip = ANY($1) AND g.source_version = $2`, [zips, version]);
  return new Map(rows.map((r) => [r.zip, r]));
}

export const getVolumeForCodes = (codes: string[]) =>
  query<{ hcpcs_code: string; data_year: number; submitted: number; denied: number; denied_hidden_max: number }>(
    `SELECT hcpcs_code, data_year::int, sum(submitted_service_cnt)::float8 AS submitted, sum(denied_services_cnt)::float8 AS denied,
        sum(denied_hidden_max)::float8 AS denied_hidden_max
     FROM psps_summary WHERE hcpcs_code = ANY($1) AND data_year = (SELECT max(data_year) FROM psps_summary)
     GROUP BY hcpcs_code, data_year`, [codes]);

export async function getLiveDataset(name: string): Promise<{ uuid: string; version: string } | null> {
  return (await query<{ uuid: string; version: string }>(
    "SELECT active_cms_uuid AS uuid, source_version AS version FROM sync_metadata WHERE dataset_name = $1 AND active_cms_uuid IS NOT NULL", [name]))[0] ?? null;
}
