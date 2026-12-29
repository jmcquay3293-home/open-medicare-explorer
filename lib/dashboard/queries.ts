import "server-only";
import { query } from "../db";
import { LEADS } from "../prospects/queries";
import { CLINICS, SPECIALTIES } from "../prospects/specialties";
import { fieldsOf, type DashFilters, type FeedSort } from "./filters";

export const FEED_PAGE = 25;
const AS_OF = "(SELECT source_version::date FROM sync_metadata WHERE dataset_name = 'New and growing practices (NPI registry)')";

export interface Group { specialty: string; fresh: number; growing: number; people: number; matched: number; freshBefore: number; growingBefore: number; peopleBefore: number; matchedBefore: number }
/** Counts by discipline for the chosen period and the one just before it. */
export const getGroups = (f: DashFilters) => query<Group>(
  `WITH ${LEADS}, x AS (
     SELECT specialty, k, at FROM o WHERE k IN ('new', 'expanding') AND ($1 = '' OR state = $1 OR new_state = $1)
     UNION ALL SELECT specialty, CASE WHEN sure AND NOT institution THEN 'matched' ELSE 'person' END, enumerated FROM recent_clinician WHERE $1 = '' OR state = $1
   ), y AS (SELECT specialty, k, at > d.v - $3::int AS now FROM x, (SELECT ${AS_OF} AS v) d WHERE specialty = ANY($2) AND at > d.v - 2 * $3::int AND at <= d.v)
   SELECT specialty, (count(*) FILTER (WHERE now AND k = 'new'))::int AS fresh, (count(*) FILTER (WHERE now AND k = 'expanding'))::int AS growing,
     (count(*) FILTER (WHERE now AND k IN ('person', 'matched')))::int AS people, (count(*) FILTER (WHERE now AND k = 'matched'))::int AS matched,
     (count(*) FILTER (WHERE NOT now AND k = 'new'))::int AS "freshBefore", (count(*) FILTER (WHERE NOT now AND k = 'expanding'))::int AS "growingBefore",
     (count(*) FILTER (WHERE NOT now AND k IN ('person', 'matched')))::int AS "peopleBefore", (count(*) FILTER (WHERE NOT now AND k = 'matched'))::int AS "matchedBefore"
   FROM y GROUP BY specialty`, [f.state, fieldsOf(f.field), Number(f.days)]);

export interface WeekRow { from: string; to: string; fresh: number; growing: number; people: number; matched: number }
/** The last 13 full weeks. Added locations are left out: they were not tracked before December 2026, so they would fake a rise. */
export const getWeeks = (f: DashFilters) => query<WeekRow>(
  `WITH x AS (
     SELECT specialty, kind AS k, enumerated AS at FROM prospect_org WHERE kind IN ('new', 'expanding') AND ($1 = '' OR state = $1)
     UNION ALL SELECT specialty, CASE WHEN sure AND NOT institution THEN 'matched' ELSE 'person' END, enumerated FROM recent_clinician WHERE $1 = '' OR state = $1
   ), w AS (SELECT ${AS_OF} - 7 * i AS till FROM generate_series(0, 12) i)
   SELECT (till - 6)::text AS "from", till::text AS "to", (count(*) FILTER (WHERE k = 'new'))::int AS fresh, (count(*) FILTER (WHERE k = 'expanding'))::int AS growing,
     (count(*) FILTER (WHERE k IN ('person', 'matched')))::int AS people, (count(*) FILTER (WHERE k = 'matched'))::int AS matched
   FROM w LEFT JOIN x ON at > till - 7 AND at <= till AND specialty = ANY($2) GROUP BY till ORDER BY till`, [f.state, fieldsOf(f.field)]);

export interface FeedRow {
  type: 1 | 2; npi: string; name: string; event: "new" | "expanding" | "clinician"; detail: string; specialty: string; city: string; state: string; happened: string; size: number | null;
  practice_npi: string | null; sure: boolean; total: number;
  /** For a web search. A clinician's row has no street, and its city is the clinician's. */
  dba: string; street: string; home_city: string; home_state: string;
}
const SORT: Record<FeedSort, string> = {
  date: "at", who: "nullif(name, '')", npi: "type", event: "event", city: "city", size: "size",
  discipline: "array_position($7::text[], specialty)", clinic: "array_position($8::text[], specialty)",
};
const BY_NAME = [...SPECIALTIES].sort((a, b) => a.name.localeCompare(b.name)).map((s) => s.id);
const BY_CLINIC = [...CLINICS].sort((a, b) => a.name.localeCompare(b.name)).flatMap((c) => SPECIALTIES.filter((s) => s.clinic === c.id).map((s) => s.id));

/** New and expanding practices (Type 2) and newly registered clinicians (Type 1) in one list. */
export const getFeed = (f: DashFilters) => query<FeedRow>(
  `WITH ${LEADS}, x AS (
     SELECT 2 AS type, npi, name, k AS event, CASE WHEN place IS NULL THEN reason ELSE 'Added ' || place END AS detail, specialty, coalesce(new_city, city) AS city, coalesce(new_state, state) AS state, at, size,
       NULL::bigint AS practice_npi, true AS sure, dba, street, city AS home_city, state AS home_state
     FROM o WHERE k IN ('new', 'expanding') AND $4 <> '1' AND ($1 = '' OR state = $1 OR new_state = $1)
     UNION ALL
     SELECT 1, r.npi, practice, 'clinician', '', r.specialty, r.city, r.state, r.enumerated, w.clinicians, practice_npi, sure, coalesce(w.dba, ''), coalesce(w.street, ''), coalesce(nullif(w.city, ''), r.city), coalesce(nullif(w.state, ''), r.state)
     FROM recent_clinician r LEFT JOIN established_owner w ON w.id = r.owner_id WHERE $4 <> '2' AND ($1 = '' OR r.state = $1) AND ($5 = 'all' OR NOT institution AND (sure OR $5 = 'any' AND practice <> ''))
   )
   SELECT type, npi::text, name, event, detail, specialty, city, state, at::text AS happened, size, practice_npi::text, sure, dba, street, home_city, home_state, count(*) OVER ()::int AS total
   FROM x, (SELECT ${AS_OF} AS v) d WHERE specialty = ANY($2) AND at > d.v - $3::int AND at <= d.v AND cardinality($7::text[]) + cardinality($8::text[]) > 0
   ORDER BY ${SORT[f.sort]} ${f.dir === "asc" ? "ASC" : "DESC"} NULLS LAST, at DESC, name, npi LIMIT ${FEED_PAGE} OFFSET $6`,
  [f.state, fieldsOf(f.field), Number(f.days), f.npi, f.matched, (f.page - 1) * FEED_PAGE, BY_NAME, BY_CLINIC]);
