import "server-only";
import { query } from "../db";
import type { Filters } from "./filters";

export interface Prospect {
  npi: string; name: string; dba: string; specialty: string; street: string; city: string; state: string; zip: string; phone: string;
  official: string; title: string; official_phone: string; enumerated: string | null; kind: string; reason: string; nearby: number;
  owner_clinicians: number; owner_sites: number; medicare: number | null; possible: number;
  /** The owner's size. Null when unknown, which is not the same as small. */
  size: number | null;
  /** The newest added location, when there is one. */
  added: string | null; added_on: string | null; total: number; happened: string;
}
export const PAGE_SIZE = 50, EXPORT_MAX = 10_000;

/** Every lead, with the date it happened (`at`) and its type after any added location (`k`). */
export const LEADS = `e AS (
       SELECT DISTINCT ON (npi) npi, first_seen, street || ', ' || city || ', ' || state || ' ' || zip AS place, state AS new_state, city AS new_city
       FROM prospect_location ORDER BY npi, first_seen DESC, street
     ), o AS (
       SELECT p.*, e.place, e.first_seen, e.new_state, e.new_city, greatest(CASE WHEN p.enumerated >= '2025-01-01' THEN p.enumerated END, e.first_seen) AS at,
         CASE WHEN e.npi IS NOT NULL AND p.kind IN ('new', 'paperwork') THEN 'expanding' ELSE p.kind END AS k
       FROM prospect_org p LEFT JOIN e USING (npi)
     )`;

/** Newest first, by registration or by the date an added location was seen, whichever is later. */
export function getProspects(f: Filters, limit: number, offset: number) {
  return query<Prospect>(
    `WITH ${LEADS}
     SELECT npi::text, name, dba, specialty, street, city, state, zip, phone, official, title, official_phone, enumerated::text, k AS kind, reason, nearby, owner_clinicians, owner_sites, medicare, possible, size,
       place AS added, first_seen::text AS added_on, at::text AS happened, count(*) OVER ()::int AS total
     FROM o
     WHERE ($1 = '' OR state = $1 OR new_state = $1) AND specialty = ANY($2) AND k = ANY($3)
       AND ($4::int IS NULL OR at > (SELECT source_version::date FROM sync_metadata WHERE dataset_name = 'New and growing practices (NPI registry)') - $4::int)
       AND ($5 = '' OR city ILIKE $5 OR new_city ILIKE $5)
       -- Unknown is never treated as solo, so an owner nobody has registered under yet stays visible.
       AND CASE $8 WHEN 'nosolo' THEN size IS NULL OR size >= 2 WHEN '2' THEN size >= 2 WHEN '5' THEN size >= 5 WHEN 'unknown' THEN size IS NULL ELSE true END
     ORDER BY at DESC, name, npi LIMIT $6 OFFSET $7`,
    [f.state, f.specialties, f.kinds, f.period === "all" ? null : Number(f.period), f.city ? `${f.city.replace(/[\\%_]/g, "\\$&")}%` : "", limit, offset, f.size]);
}

/** How many leads a size filter leaves out only because their size is unknown. */
export const countUnknown = async (f: Filters): Promise<number> =>
  f.size === "2" || f.size === "5" ? (await getProspects({ ...f, size: "unknown" }, 1, 0))[0]?.total ?? 0 : 0;

export const getRegistryDate = async (): Promise<string | null> =>
  (await query<{ v: string }>("SELECT source_version AS v FROM sync_metadata WHERE dataset_name = 'New and growing practices (NPI registry)'"))[0]?.v ?? null;
