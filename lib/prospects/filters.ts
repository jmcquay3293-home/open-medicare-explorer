import { STATES } from "../states";
import { typed } from "../text";
import { SPECIALTIES } from "./specialties";

export const KINDS = [
  { id: "new", name: "Likely new" }, { id: "expanding", name: "Likely expanding" },
  { id: "paperwork", name: "Likely paperwork" }, { id: "larger", name: "Larger organization" }, { id: "doubtful", name: "Unlikely a clinic" },
] as const;
export const PERIODS = [{ id: "30", name: "Last 30 days" }, { id: "90", name: "Last 90 days" }, { id: "365", name: "Last 12 months" }, { id: "all", name: "Since January 2025" }] as const;

export const SIZES = [
  { id: "nosolo", name: "Hide likely solo owners" }, { id: "2", name: "2 or more clinicians" }, { id: "5", name: "5 or more clinicians" },
  { id: "unknown", name: "Size unknown" }, { id: "any", name: "All sizes" },
] as const;

export interface Filters { state: string; specialties: string[]; kinds: string[]; period: string; size: string; city: string; page: number }
type Raw = Record<string, string | string[] | undefined>;
const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** `go` marks a submitted form, so that clearing every box is not mistaken for a first visit. */
export function readFilters(q: Raw): Filters {
  const first = list(q.go)[0] !== "1", one = (k: string) => typed(list(q[k])[0] ?? "");
  const state = one("state"), page = Number(one("page"));
  return {
    state: STATES.includes(state) ? state : first ? "NY" : "",
    specialties: first ? SPECIALTIES.filter((s) => s.start).map((s) => s.id) : SPECIALTIES.map((s) => s.id as string).filter((id) => list(q.sp).includes(id)),
    kinds: first ? ["new", "expanding"] : KINDS.map((k) => k.id as string).filter((id) => list(q.kind).includes(id)),
    period: PERIODS.some((p) => p.id === one("period")) ? one("period") : "90",
    size: SIZES.some((x) => x.id === one("size")) ? one("size") : "nosolo",
    city: one("city").slice(0, 40), page: Number.isInteger(page) && page > 1 && page < 10_000 ? page : 1,
  };
}
export function toQuery(f: Filters, page = 1): string {
  const q = new URLSearchParams({ go: "1", state: f.state, period: f.period, size: f.size, city: f.city });
  for (const s of f.specialties) q.append("sp", s);
  for (const k of f.kinds) q.append("kind", k);
  if (page > 1) q.set("page", String(page));
  return q.toString();
}

/** One CSV cell. A leading =, +, - or @ would run as a formula in Excel, so it gets a quote mark. */
export function csvCell(v: string | number | null): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const phone = (d: string) => (d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d);
