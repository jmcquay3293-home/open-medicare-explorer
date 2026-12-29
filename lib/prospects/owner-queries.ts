import "server-only";
import { query } from "../db";
import { MIN_BUSY, OWNER_PLACES, OWNER_SIZES, type OwnerFilters } from "./established-filters";

export interface OwnerRow {
  id: string; name: string; dba: string; type: string; specialty: string; specialties: string[]; mix: Record<string, number>; clinicians: number; placed: number; services: number;
  offices: number; offices_possible: number; entities: number; states: string[]; cities: string[]; street: string; city: string; state: string; zip: string; phone: string;
  official: string; title: string; official_phone: string; since: number | null; customer: string; fit: string[]; joined: string[]; joined_possible: number; pacs: string[]; total: number;
}
const like = (s: string) => s.replace(/[\\%_]/g, "\\$&");

const ORDER: Record<string, string> = {
  // Volume has its own rankings, so it does not steer the match for therapy. For physicians it is the best sign there is.
  best: "cardinality(CASE WHEN type = 'therapy' THEN array_remove(fit, 'High Medicare volume') ELSE fit END) DESC, CASE WHEN type = 'therapy' THEN offices ELSE 0 END DESC, services DESC", offices: "offices DESC, clinicians DESC", size: "clinicians DESC, offices DESC", volume: "services DESC, clinicians DESC",
  joined: "cardinality(joined) DESC, joined_possible DESC, clinicians DESC",
  busy: `CASE WHEN placed >= ${MIN_BUSY} THEN services::float8 / placed END DESC NULLS LAST, services DESC`,
};
/** The minimums for locations and therapists apply to therapy practices only. */
export function getOwners(f: OwnerFilters, limit: number, offset: number) {
  const size = OWNER_SIZES.find((s) => s.id === f.size)!, places = OWNER_PLACES.find((s) => s.id === f.places)!;
  return query<OwnerRow>(
    `SELECT id::text, name, dba, type, specialty, specialties, mix, clinicians, placed, services::float8, offices, offices_possible, entities, states, cities, street, city, state, zip, phone,
       official, title, official_phone, since, customer, fit, joined, joined_possible, pacs::text[], count(*) OVER ()::int AS total
     FROM established_owner
     WHERE ($1 = '' OR $1 = ANY(states)) AND ($2 = '' OR EXISTS (SELECT 1 FROM unnest(cities) c WHERE c LIKE upper($2))) AND ($3 = '' OR name ILIKE $3 OR dba ILIKE $3)
       AND clinicians BETWEEN $4 AND $5 AND specialty = ANY($6) AND type = ANY($7) AND ($8 OR customer = '') 
       AND (type <> 'therapy' OR offices >= $11 AND offices + offices_possible >= $12 AND coalesce((mix->>'PT')::int, 0) + coalesce((mix->>'OT')::int, 0) + coalesce((mix->>'SLP')::int, 0) >= 3)
     ORDER BY ${ORDER[f.sort]}, name, id LIMIT $9 OFFSET $10`,
    [f.state, f.city && `${like(f.city)}%`, f.q && `%${like(f.q)}%`, size.min, size.max, f.specialties, f.types, f.customers, limit, offset, places.sure, places.any]);
}
