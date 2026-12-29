import { STATES } from "../states";
import { typed } from "../text";

export const OWNER_TYPES = [
  { id: "therapy", name: "Therapy practice" }, { id: "physician", name: "Physician practice" },
  { id: "other", name: "Multi-specialty or unclear" }, { id: "hospital", name: "Hospital or public" }, { id: "care", name: "Senior care or agency" },
] as const;
export const OWNER_SPECIALTIES = [
  { id: "PT", name: "Physical therapy" }, { id: "OT", name: "Occupational therapy" }, { id: "SLP", name: "Speech therapy" }, { id: "POD", name: "Podiatry" }, { id: "ORTHO", name: "Orthopedics" },
  { id: "FM", name: "Family medicine" }, { id: "CARD", name: "Cardiology" }, { id: "GI", name: "Gastroenterology" }, { id: "URO", name: "Urology" },
  { id: "APP", name: "NPs and PAs" }, { id: "AUD", name: "Audiology" }, { id: "RD", name: "Dietitians" },
] as const;
export const OWNER_SIZES = [
  { id: "3-49", name: "3 to 49 clinicians", min: 3, max: 49 }, { id: "3-14", name: "3 to 14", min: 3, max: 14 }, { id: "15-49", name: "15 to 49", min: 15, max: 49 },
  { id: "50", name: "50 or more", min: 50, max: 1e6 }, { id: "any", name: "All sizes", min: 0, max: 1e6 },
] as const;
export const OWNER_PLACES = [
  { id: "2", name: "2 or more", sure: 2, any: 2 }, { id: "2?", name: "2 or more, or possibly", sure: 0, any: 2 }, { id: "4", name: "4 or more", sure: 4, any: 4 }, { id: "any", name: "Any number", sure: 0, any: 0 },
] as const;
export const OWNER_SORTS = [{ id: "best", name: "Best match" }, { id: "joined", name: "Recently added clinicians" }, { id: "offices", name: "Most locations" }, { id: "size", name: "Most clinicians" }, { id: "volume", name: "Medicare volume, total" }, { id: "busy", name: "Medicare volume, per clinician" }] as const;
/** Fewer than this and one person's year would stand for the whole practice. */
export const MIN_BUSY = 2;
export const specialtyLabel = (id: string) => OWNER_SPECIALTIES.find((s) => s.id === id)?.name ?? id;

export interface OwnerFilters { q: string; state: string; city: string; size: string; places: string; sort: string; specialties: string[]; types: string[]; customers: boolean; page: number }
type Raw = Record<string, string | string[] | undefined>;
const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

export function readOwnerFilters(r: Raw): OwnerFilters {
  const first = list(r.go)[0] !== "1", one = (k: string) => typed(list(r[k])[0] ?? ""), page = Number(one("page"));
  return {
    q: one("q").slice(0, 80), state: STATES.includes(one("state")) ? one("state") : first ? "NY" : "", city: one("city").slice(0, 40),
    size: OWNER_SIZES.some((s) => s.id === one("size")) ? one("size") : "3-49",
    places: OWNER_PLACES.some((s) => s.id === one("places")) ? one("places") : "2", sort: OWNER_SORTS.some((s) => s.id === one("sort")) ? one("sort") : "best",
    specialties: first ? ["PT", "OT", "SLP"] : OWNER_SPECIALTIES.map((s) => s.id as string).filter((id) => list(r.sp).includes(id)),
    types: first ? ["therapy"] : OWNER_TYPES.map((t) => t.id as string).filter((id) => list(r.type).includes(id)),
    customers: list(r.customers)[0] === "1", page: Number.isInteger(page) && page > 1 && page < 10_000 ? page : 1,
  };
}
export function ownerQuery(f: OwnerFilters, page = 1): string {
  const q = new URLSearchParams({ go: "1", q: f.q, state: f.state, city: f.city, size: f.size, places: f.places, sort: f.sort });
  for (const s of f.specialties) q.append("sp", s);
  for (const t of f.types) q.append("type", t);
  if (f.customers) q.set("customers", "1");
  if (page > 1) q.set("page", String(page));
  return q.toString();
}
