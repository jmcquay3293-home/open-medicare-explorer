import { STATES } from "../states";
import { professionById, type Profession } from "./professions";

export const MAX_CODES = 6;
export const MATCHES = [{ id: "all", name: "Bills every code" }, { id: "any", name: "Bills any of them" }] as const;
export const SHARES = [
  { id: "0", name: "Any share", min: 0 }, { id: "10", name: "10% or more", min: 0.1 }, { id: "25", name: "25% or more", min: 0.25 }, { id: "50", name: "50% or more", min: 0.5 },
  { id: "75", name: "75% or more", min: 0.75 }, { id: "90", name: "90% or more", min: 0.9 }, { id: "only", name: "Only these codes", min: 0.9999 },
] as const;
export const TEAMS = [
  { id: "any", name: "All sizes", min: 1, max: 1e6 }, { id: "2", name: "2 or more clinicians", min: 2, max: 1e6 }, { id: "5-49", name: "5 to 49 clinicians", min: 5, max: 49 }, { id: "50", name: "50 or more clinicians", min: 50, max: 1e6 },
] as const;
export const SORTS = [
  { id: "most", name: "Most services" }, { id: "least", name: "Fewest services" }, { id: "high", name: "Highest share of mix" }, { id: "low", name: "Lowest share of mix" },
] as const;

export interface CodeSearch {
  /** Null means every specialty we load. */
  profession: Profession | null;
  state: string; codes: string[]; bad: string[]; match: string; share: string; team: string; sort: string; page: number;
}
type Raw = Record<string, string | string[] | undefined>;

export function readCodeSearch(r: Raw): CodeSearch {
  const one = (k: string) => { const v = r[k]; return (Array.isArray(v) ? v[0] : v ?? "").trim(); };
  const pick = (k: string, list: readonly { id: string }[]) => (list.some((x) => x.id === one(k)) ? one(k) : list[0].id);
  const words = [...new Set(one("code").toUpperCase().split(/[\s,;]+/).filter(Boolean))].slice(0, 20), fits = (w: string) => /^[A-Z0-9]\d{3}[A-Z0-9]$/.test(w);
  const codes = words.filter(fits), page = Number(one("page"));
  return {
    profession: professionById(one("prof")),
    state: STATES.includes(one("state")) ? one("state") : "", codes: codes.slice(0, MAX_CODES), bad: [...words.filter((w) => !fits(w)), ...codes.slice(MAX_CODES)],
    match: pick("match", MATCHES), share: pick("share", SHARES), team: pick("team", TEAMS), sort: pick("sort", SORTS), page: Number.isInteger(page) && page > 1 && page < 10_000 ? page : 1,
  };
}
export function codeSearchUrl(s: CodeSearch, change: Partial<CodeSearch> = {}): string {
  const x = { ...s, page: 1, ...change }, q = new URLSearchParams({ prof: x.profession?.id ?? "ANY", state: x.state, code: x.codes.join(" ") });
  if (x.match !== MATCHES[0].id) q.set("match", x.match);
  if (x.share !== SHARES[0].id) q.set("share", x.share);
  if (x.team !== TEAMS[0].id) q.set("team", x.team);
  if (x.sort !== SORTS[0].id) q.set("sort", x.sort);
  if (x.page > 1) q.set("page", String(x.page));
  return `/coding?${q}`;
}
