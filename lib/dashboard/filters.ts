import { CLINICS, SPECIALTIES } from "../prospects/specialties";
import { STATES } from "../states";

export const DAYS = [{ id: "7", name: "Last 7 days" }, { id: "30", name: "Last 30 days" }, { id: "90", name: "Last 90 days" }] as const;
export const NPI_TYPES = [{ id: "all", name: "Both types" }, { id: "2", name: "Type 2: practices" }, { id: "1", name: "Type 1: clinicians" }] as const;
export const MATCHED = [{ id: "yes", name: "Matched by phone" }, { id: "any", name: "Matched by phone or address" }, { id: "all", name: "Everyone" }] as const;
/** Columns of the two tables, with the direction that is most useful first. */
export const FEED_SORTS = { date: "desc", who: "asc", npi: "desc", event: "asc", discipline: "asc", clinic: "asc", city: "asc", size: "desc" } as const;
export const GROUP_SORTS = { discipline: "asc", clinic: "asc", fresh: "desc", growing: "desc", people: "desc", matched: "desc" } as const;
export type FeedSort = keyof typeof FEED_SORTS;
export type GroupSort = keyof typeof GROUP_SORTS;
export type Dir = "asc" | "desc";

export interface DashFilters { state: string; field: string; days: string; npi: string; matched: string; sort: FeedSort; dir: Dir; by: GroupSort; bydir: Dir; page: number }
type Raw = Record<string, string | string[] | undefined>;

export function readDash(r: Raw): DashFilters {
  const one = (k: string) => { const v = r[k]; return (Array.isArray(v) ? v[0] : v ?? "").trim(); };
  const pick = <T extends string>(k: string, ok: readonly T[], or: T): T => (ok as readonly string[]).includes(one(k)) ? (one(k) as T) : or;
  const sort = pick("sort", Object.keys(FEED_SORTS) as FeedSort[], "date"), by = pick("by", Object.keys(GROUP_SORTS) as GroupSort[], "fresh"), page = Number(one("page"));
  return {
    state: r.state === undefined ? "NY" : STATES.includes(one("state")) ? one("state") : "",
    field: pick("field", [...CLINICS.map((c) => c.id), ...SPECIALTIES.map((s) => s.id)] as string[], ""), days: pick("days", DAYS.map((d) => d.id), "30"), npi: pick("npi", NPI_TYPES.map((n) => n.id), "all"),
    matched: pick("matched", MATCHED.map((m) => m.id), "yes"), sort, dir: pick("dir", ["asc", "desc"] as const, FEED_SORTS[sort]), by, bydir: pick("bydir", ["asc", "desc"] as const, GROUP_SORTS[by]),
    page: Number.isInteger(page) && page > 1 && page < 10_000 ? page : 1,
  };
}
export function dashUrl(f: DashFilters, change: Partial<DashFilters> = {}): string {
  const x = { ...f, page: 1, ...change };
  return `/?${new URLSearchParams({ state: x.state, field: x.field, days: x.days, npi: x.npi, matched: x.matched, sort: x.sort, dir: x.dir, by: x.by, bydir: x.bydir, ...(x.page > 1 && { page: String(x.page) }) })}`;
}
/** The specialties behind a choice such as "therapy", "PT" or all. */
export const fieldsOf = (field: string): string[] => SPECIALTIES.filter((s) => !field || s.id === field || s.clinic === field).map((s) => s.id);
