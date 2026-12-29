import type { NamedRow } from "./rows";

export interface Link { npi: string; pac_id: string; sole: boolean; name: string; npis: string[] }
export interface Found {
  kind: "practice" | "individual" | "organization";
  id: string; name: string; city: string; npis: string[];
  clinicians: number; services: number; days: number;
  /** Clinicians with this code who also belong to other groups. Their services are not in the total. */
  shared: number;
}
export interface FinderResult { rows: Found[]; total: number; unassigned: { clinicians: number; services: number } }

/**
 * Ranks who billed one code. A clinician's services count toward a group only
 * when it was their only group all year. Services from clinicians with several
 * groups are reported apart, never guessed or split.
 */
export function rankBillers(rows: NamedRow[], links: Link[]): FinderResult {
  const linksOf = new Map<string, Link[]>();
  for (const l of links) linksOf.set(l.npi, [...(linksOf.get(l.npi) ?? []), l]);
  const found = new Map<string, Found & { npiSet: Set<string>; cities: Map<string, number> }>();
  const open = (key: string, f: Omit<Found, "clinicians" | "services" | "days" | "shared" | "city">) => {
    let x = found.get(key);
    if (!x) found.set(key, (x = { ...f, city: "", clinicians: 0, services: 0, days: 0, shared: 0, npiSet: new Set(), cities: new Map() }));
    return x;
  };
  const unassigned = { npis: new Set<string>(), services: 0 };
  let total = 0;
  const sharedSeen = new Set<string>();
  for (const r of rows) {
    total += r.services;
    const mine = r.organization ? [] : linksOf.get(r.npi) ?? [];
    if (mine.length > 1 || (mine.length === 1 && !mine[0].sole)) {
      unassigned.npis.add(r.npi); unassigned.services += r.services;
      for (const l of mine) {
        const x = open(`p${l.pac_id}`, { kind: "practice", id: l.pac_id, name: l.name, npis: l.npis });
        if (!sharedSeen.has(`${l.pac_id}|${r.npi}`)) { sharedSeen.add(`${l.pac_id}|${r.npi}`); x.shared++; }
      }
      continue;
    }
    const x = mine.length === 1
      ? open(`p${mine[0].pac_id}`, { kind: "practice", id: mine[0].pac_id, name: mine[0].name, npis: mine[0].npis })
      : open(`n${r.npi}`, { kind: r.organization ? "organization" : "individual", id: r.npi, name: r.name, npis: [r.npi] });
    x.services += r.services; x.days += r.days; x.npiSet.add(r.npi);
    x.cities.set(r.city, (x.cities.get(r.city) ?? 0) + r.services);
  }
  const out = [...found.values()].filter((x) => x.services > 0).map(({ npiSet, cities, ...x }): Found => ({
    ...x, clinicians: npiSet.size, city: [...cities].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "",
  }));
  return { rows: out.sort((a, b) => b.services - a.services || a.name.localeCompare(b.name)), total, unassigned: { clinicians: unassigned.npis.size, services: unassigned.services } };
}
