export interface Use { npi: string; services: number; days: number }
export interface Link { npi: string; pac_id: string; sole: boolean; name: string; npis: string[]; city: string }
/** A biller with no group on file. */
export interface Solo { npi: string; name: string; city: string; organization: boolean }
export interface Found {
  kind: "practice" | "individual" | "organization";
  id: string; name: string; city: string; npis: string[];
  clinicians: number; services: number; days: number;
  /** Linked clinicians with this code whose services could not be placed. They are not in `services`. */
  unclear: number;
  /** The total if every one of those services were this group's: the high end of its range. */
  most: number;
}
export interface FinderResult { rows: Found[]; total: number; unplaced: { clinicians: number; services: number } }

/**
 * Ranks who billed one code. A clinician's services count toward a group only
 * when the link is certain enough (`sole`). The rest are reported apart, never
 * guessed or split. Expects one use per clinician.
 */
export function rankBillers(uses: Use[], links: Link[], solos: Solo[]): FinderResult {
  const linksOf = Map.groupBy(links, (l) => l.npi), soloOf = new Map(solos.map((s) => [s.npi, s]));
  const found = new Map<string, Found>();
  const practice = (l: Link) => {
    let x = found.get(l.pac_id);
    if (!x) found.set(l.pac_id, (x = { kind: "practice", id: l.pac_id, name: l.name, city: l.city, npis: l.npis, clinicians: 0, services: 0, days: 0, unclear: 0, most: 0 }));
    return x;
  };
  const out: Found[] = [], unplaced = { clinicians: 0, services: 0 };
  let total = 0;
  for (const u of uses) {
    total += u.services;
    const mine = linksOf.get(u.npi) ?? [], solo = soloOf.get(u.npi);
    if (mine.length === 1 && mine[0].sole) {
      const x = practice(mine[0]);
      x.clinicians++; x.services += u.services; x.most += u.services; x.days += u.days;
    } else if (mine.length === 0 && solo) {
      out.push({ kind: solo.organization ? "organization" : "individual", id: u.npi, name: solo.name, city: solo.city, npis: [u.npi], clinicians: 1, services: u.services, days: u.days, unclear: 0, most: u.services });
    } else {
      unplaced.clinicians++; unplaced.services += u.services;
      for (const l of mine) { const x = practice(l); x.unclear++; x.most += u.services; }
    }
  }
  const rows = [...out, ...found.values()];
  return { rows: rows.sort((a, b) => b.services - a.services || b.most - a.most || a.name.localeCompare(b.name)), total, unplaced };
}
