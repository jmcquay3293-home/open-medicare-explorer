/** Coding pattern math. Pure functions, shared by the data loader and the pages. */
export interface CodingRow {
  npi: string; code: string; state: string; organization: boolean; drug: boolean;
  services: number;
  /** Patient days: one patient seen on one day counts once. */
  days: number;
}
export interface CodeUse { code: string; services: number; days: number; share: number; perDay: number; clinicians: number }
export interface Mix { codes: CodeUse[]; services: number }

/**
 * Adds rows up by code. Office and facility rows for one code are combined, and
 * drugs are left out because their units are doses.
 */
export function codeMix(rows: Pick<CodingRow, "npi" | "code" | "services" | "days" | "drug">[]): Mix {
  const by = new Map<string, { services: number; days: number; npis: Set<string> }>();
  let total = 0;
  for (const r of rows) {
    if (r.drug) continue;
    const c = by.get(r.code) ?? { services: 0, days: 0, npis: new Set() };
    c.services += r.services; c.days += r.days; c.npis.add(r.npi);
    by.set(r.code, c);
    total += r.services;
  }
  const codes = [...by].map(([code, c]) => ({
    code, services: c.services, days: c.days, clinicians: c.npis.size,
    share: total > 0 ? c.services / total : 0, perDay: c.days > 0 ? c.services / c.days : 0,
  }));
  return { codes: codes.sort((a, b) => b.services - a.services || a.code.localeCompare(b.code)), services: total };
}

/** Percentile with straight-line interpolation. `sorted` must be ascending and not empty. */
export function percentile(sorted: number[], p: number): number {
  const at = (sorted.length - 1) * p, low = Math.floor(at), high = Math.ceil(at);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
}

export interface PeerRow {
  state: string; code: string;
  /** Peers with this code on file, out of all peers. */
  billers: number; peers: number;
  services: number; totalServices: number;
  share: [number, number, number]; perDay: [number, number, number]; // 10th, 50th and 90th percentiles
}

/** Fewer than this and a "usual range" would really describe a few people. */
export const MIN_BILLERS = 11;

/**
 * How individual clinicians, or organizations such as surgery centers, use each code, nationally (state "") and by state.
 * Ranges describe only the clinicians who have the code on file: for the others
 * CMS does not say whether the use was zero or 10 patients or fewer.
 */
export function buildPeers(rows: CodingRow[], organizations = false): PeerRow[] {
  const people = new Map<string, { state: string; rows: CodingRow[] }>();
  for (const r of rows) {
    if (r.organization !== organizations || r.drug) continue;
    const p = people.get(r.npi);
    if (p) p.rows.push(r); else people.set(r.npi, { state: r.state, rows: [r] });
  }
  const areas = new Map<string, { peers: number; total: number; codes: Map<string, { services: number; share: number[]; perDay: number[] }> }>();
  for (const { state, rows: own } of people.values()) {
    const mix = codeMix(own);
    for (const area of state ? ["", state] : [""]) {
      let a = areas.get(area);
      if (!a) areas.set(area, (a = { peers: 0, total: 0, codes: new Map() }));
      a.peers++; a.total += mix.services;
      for (const c of mix.codes) {
        let k = a.codes.get(c.code);
        if (!k) a.codes.set(c.code, (k = { services: 0, share: [], perDay: [] }));
        k.services += c.services; k.share.push(c.share); k.perDay.push(c.perDay);
      }
    }
  }
  const spread = (v: number[]): [number, number, number] => {
    v.sort((x, y) => x - y);
    return [percentile(v, 0.1), percentile(v, 0.5), percentile(v, 0.9)];
  };
  return [...areas].flatMap(([state, a]) => [...a.codes].filter(([, k]) => k.share.length >= MIN_BILLERS).map(([code, k]) => ({
    state, code, billers: k.share.length, peers: a.peers, services: k.services, totalServices: a.total,
    share: spread(k.share), perDay: spread(k.perDay),
  })));
}

export type Standing = "low" | "usual" | "high";
/** Where a value falls against the 10th to 90th percentile range. */
export const standing = (v: number, [low, , high]: [number, number, number]): Standing =>
  v < low - 1e-6 ? "low" : v > high + 1e-6 ? "high" : "usual";

export interface GroupRow { npi: string; pacId: string; enrollmentId: string; name: string; state: string; total: number }
export interface Links {
  practices: { pacId: string; name: string; states: string[]; enrollmentIds: string[] }[];
  /**
   * `sole`: all of this clinician's billing can be counted for this group.
   * `basis`: the year of the record behind the link.
   */
  clinicians: { npi: string; pacId: string; sole: boolean; basis: 2024 | 2026 }[];
  /** Among clinicians with one certain group in 2024 and one in the later file, how many are the same. */
  check: { compared: number; same: number };
  usedLater: boolean;
}

/** The later file fills gaps only if it agrees with known 2024 groups at least this often. */
export const MIN_AGREEMENT = 0.9;

/**
 * Links clinicians to the groups they assigned their billing to.
 *
 * `lists` are CMS's group lists from both ends of the billing year. They leave
 * some links out, but give each clinician's true number of groups, so a list is
 * trusted only when it has that many. `later` is a complete file from after the
 * year, used only for clinicians the lists do not mention at all.
 */
export function buildLinks(lists: GroupRow[][], later: GroupRow[], billedIn: Map<string, Set<string>>): Links {
  const groups = new Map<string, { name: string; states: Set<string>; enrollments: Set<string> }>();
  const note = (r: GroupRow, rename: boolean) => {
    const g = groups.get(r.pacId) ?? { name: r.name, states: new Set<string>(), enrollments: new Set<string>() };
    if (r.name && (rename || !g.name)) g.name = r.name;
    if (r.state) g.states.add(r.state);
    if (r.enrollmentId) g.enrollments.add(r.enrollmentId);
    groups.set(r.pacId, g);
  };
  const then = new Map<string, { pacs: Set<string>; complete: boolean }>();
  for (const rows of lists)
    for (const [npi, own] of Map.groupBy(rows.filter((r) => billedIn.has(r.npi)), (r) => r.npi)) {
      const t = then.get(npi) ?? { pacs: new Set<string>(), complete: true };
      for (const r of own) { t.pacs.add(r.pacId); note(r, true); }
      if (own.length < Math.max(...own.map((r) => r.total))) t.complete = false;
      then.set(npi, t);
    }
  const now = new Map<string, Set<string>>();
  for (const r of later) if (billedIn.has(r.npi)) { note(r, false); now.set(r.npi, (now.get(r.npi) ?? new Set<string>()).add(r.pacId)); }

  // A group with no enrollment in any state where the clinician bills cannot be the whole story.
  const fits = (npi: string, pac: string) => [...billedIn.get(npi)!].some((st) => groups.get(pac)!.states.has(st));
  const check = { compared: 0, same: 0 };
  for (const [npi, t] of then) {
    const n = now.get(npi), [pac] = t.pacs;
    if (t.pacs.size !== 1 || !t.complete || !fits(npi, pac) || n?.size !== 1) continue;
    check.compared++;
    if (n.has(pac)) check.same++;
  }
  const usedLater = check.compared > 0 && check.same / check.compared >= MIN_AGREEMENT;

  const clinicians: Links["clinicians"] = [];
  for (const npi of billedIn.keys()) {
    const t = then.get(npi), pacs = t?.pacs ?? now.get(npi);
    if (!pacs) continue;
    for (const pacId of pacs)
      clinicians.push({ npi, pacId, basis: t ? 2024 : 2026, sole: pacs.size === 1 && fits(npi, pacId) && (t ? t.complete : usedLater) });
  }
  const linked = new Set(clinicians.map((c) => c.pacId));
  return {
    practices: [...groups].filter(([id]) => linked.has(id)).map(([pacId, g]) => ({ pacId, name: g.name, states: [...g.states].sort(), enrollmentIds: [...g.enrollments] })),
    clinicians, check, usedLater,
  };
}

/**
 * The clinicians with billing in every year from `from` on. Following only them
 * keeps hiring and departures from looking like a change in coding. The span is
 * the longest that still keeps half of the team, or else the largest group.
 * Years CMS did not answer for are skipped.
 */
export function sameClinicians(years: { year: number; rows: Pick<CodingRow, "npi" | "drug">[] | null }[]): { from: number; npis: Set<string> } | null {
  const known = years.filter((y) => y.rows).map((y) => ({ year: y.year, npis: new Set(y.rows!.filter((r) => !r.drug).map((r) => r.npi)) }));
  const team = known.at(-1)?.npis ?? new Set<string>();
  let best: { from: number; npis: Set<string> } | null = null;
  for (let i = 0; i + 1 < known.length; i++) {
    const npis = new Set([...team].filter((n) => known.slice(i).every((y) => y.npis.has(n))));
    if (npis.size > (best?.npis.size ?? 0)) best = { from: known[i].year, npis };
    if (npis.size > 0 && npis.size * 2 >= team.size) break;
  }
  return best;
}
