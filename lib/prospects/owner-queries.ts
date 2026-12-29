import "server-only";
import { query } from "../db";
import { OWNER_SIZES, type OwnerFilters } from "./established-filters";

export interface OwnerRow {
  id: string; name: string; dba: string; type: string; specialty: string; specialties: string[]; mix: Record<string, number>; clinicians: number; placed: number; services: number;
  offices: number; entities: number; states: string[]; cities: string[]; street: string; city: string; state: string; zip: string; phone: string;
  official: string; title: string; official_phone: string; since: number | null; customer: string; fit: string[]; pacs: string[]; total: number;
}
const like = (s: string) => s.replace(/[\\%_]/g, "\\$&");

/** Most fit signals first, then the most clinicians. */
export function getOwners(f: OwnerFilters, limit: number, offset: number) {
  const size = OWNER_SIZES.find((s) => s.id === f.size)!;
  return query<OwnerRow>(
    `SELECT id::text, name, dba, type, specialty, specialties, mix, clinicians, placed, services::float8, offices, entities, states, cities, street, city, state, zip, phone,
       official, title, official_phone, since, customer, fit, pacs::text[], count(*) OVER ()::int AS total
     FROM established_owner
     WHERE ($1 = '' OR $1 = ANY(states)) AND ($2 = '' OR EXISTS (SELECT 1 FROM unnest(cities) c WHERE c LIKE upper($2))) AND ($3 = '' OR name ILIKE $3 OR dba ILIKE $3)
       AND clinicians BETWEEN $4 AND $5 AND specialty = ANY($6) AND type = ANY($7) AND ($8 OR customer = '')
     ORDER BY cardinality(fit) DESC, clinicians DESC, name, id LIMIT $9 OFFSET $10`,
    [f.state, f.city && `${like(f.city)}%`, f.q && `%${like(f.q)}%`, size.min, size.max, f.specialties, f.types, f.customers, limit, offset]);
}
