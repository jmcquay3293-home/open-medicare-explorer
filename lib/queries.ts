import "server-only";
import { query } from "./db";

export interface Release {
  source_version: string; effective_quarter: string; effective_from: string; effective_to: string;
  work_gpci_floor: string | null; adjustment_note: string | null;
}
export interface Rvu {
  hcpcs_code: string; modifier: string; short_desc: string; status_code: string;
  work_rvu: string; non_fac_pe_rvu: string; fac_pe_rvu: string; mp_rvu: string;
  non_fac_na: boolean; fac_na: boolean; bilat_ind: string; global_days: string;
  conversion_factor: string; qp_conversion_factor: string | null;
  opps_non_fac_pe_rvu: string | null; opps_fac_pe_rvu: string | null; opps_mp_rvu: string | null;
  qp_opps_non_fac_pe_rvu: string | null; qp_opps_fac_pe_rvu: string | null; qp_opps_mp_rvu: string | null;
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
    FROM pfs_release r WHERE EXISTS (SELECT 1 FROM pfs_rvu v WHERE v.source_version = r.source_version)
    ORDER BY effective_from`);

export const getRvus = (version: string, code: string) =>
  query<Rvu>("SELECT * FROM pfs_rvu WHERE source_version = $1 AND hcpcs_code = $2 ORDER BY modifier", [version, code]);

export const getLocalities = (version: string) =>
  query<Locality>("SELECT * FROM pfs_gpci WHERE source_version = $1 ORDER BY state, locality_name", [version]);

export const getZip = (zip: string) =>
  query<{ carrier: string; locality: string }>("SELECT carrier, locality FROM zip_locality WHERE zip = $1", [zip]);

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
