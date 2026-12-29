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
 * How individual clinicians use each code, nationally (state "") and by state.
 * Ranges describe only the clinicians who have the code on file: for the others
 * CMS does not say whether the use was zero or 10 patients or fewer.
 */
export function buildPeers(rows: CodingRow[]): PeerRow[] {
  const people = new Map<string, { state: string; rows: CodingRow[] }>();
  for (const r of rows) {
    if (r.organization || r.drug) continue;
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

export interface GroupRow { npi: string; pacId: string; enrollmentId: string; name: string; state: string }
export interface Links {
  practices: { pacId: string; name: string; states: string[]; enrollmentIds: string[] }[];
  /** `sole`: the only group this clinician was linked to all year, so their billing can be counted there. */
  clinicians: { npi: string; pacId: string; sole: boolean }[];
}

/** Combines group links from the start and the end of the year. The later file's names win. */
export function buildLinks(snapshots: GroupRow[][], keep: Set<string>): Links {
  const groups = new Map<string, { name: string; states: Set<string>; enrollments: Set<string> }>();
  const of = new Map<string, Set<string>>();
  for (const rows of snapshots) for (const r of rows) {
    if (!keep.has(r.npi)) continue;
    const g = groups.get(r.pacId) ?? { name: r.name, states: new Set(), enrollments: new Set() };
    g.name = r.name || g.name;
    if (r.state) g.states.add(r.state);
    if (r.enrollmentId) g.enrollments.add(r.enrollmentId);
    groups.set(r.pacId, g);
    of.set(r.npi, (of.get(r.npi) ?? new Set()).add(r.pacId));
  }
  return {
    practices: [...groups].map(([pacId, g]) => ({ pacId, name: g.name, states: [...g.states].sort(), enrollmentIds: [...g.enrollments] })),
    clinicians: [...of].flatMap(([npi, pacs]) => [...pacs].map((pacId) => ({ npi, pacId, sole: pacs.size === 1 }))),
  };
}
