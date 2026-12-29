import { placeKey, type Org } from "./registry";

export type Kind = "new" | "expanding" | "paperwork" | "larger";
export interface Verdict { kind: Kind; reason: string; related: number }

/** This many linked registrations means a chain or a hospital, not an independent practice. */
export const CHAIN = 10;
const HOSPITAL = /\b(HOSPITALS?|HEALTH ?SYSTEMS?|MEDICAL CENTER|UNIVERSITY|HEALTHCARE SYSTEM|REGIONAL HEALTH|COUNTY OF|DEPARTMENT OF|STATE OF|VETERANS)\b/;
const SUFFIX = /\b(LLC|L L C|PLLC|P L L C|INC|INCORPORATED|CORP|CORPORATION|CO|LTD|LLP|LP|PC|P C|PA|P A|PSC|APC|SC|PLC|THE)\b/g;

const tidy = (s: string) => s.toUpperCase().replace(/&/g, " AND ").replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
export const nameKey = (s: string) => tidy(tidy(s).replace(SUFFIX, " "));

/** The ways two registrations can belong to one owner. A shared address alone is not one: buildings hold many practices. */
function keys(o: Org): [string, string][] {
  const out: [string, string][] = [], name = nameKey(o.name), official = tidy(o.official);
  if (name) out.push([`n|${name}|${o.state}`, "the same legal name"]);
  if (official.includes(" ")) {
    if (o.officialPhone) out.push([`p|${official}|${o.officialPhone}`, `the same official, ${o.official}`]);
    // A name alone could be two people, so the state and specialty must agree as well.
    out.push([`o|${official}|${o.state}|${o.specialty}`, `an official with the same name, ${o.official}`]);
  }
  if (o.phone) out.push([`t|${o.phone}`, "the same phone number"]);
  return out;
}

/** Judges each organization registered since `since` against everything registered before it. */
export function classify(orgs: Org[], since: string): Map<string, Verdict> {
  const index = new Map<string, Org[]>();
  for (const o of orgs) for (const [k] of keys(o)) { const l = index.get(k); if (l) l.push(o); else index.set(k, [o]); }
  const earlier = (a: Org, b: Org) => a.enumerated < b.enumerated || (a.enumerated === b.enumerated && a.npi < b.npi);
  const out = new Map<string, Verdict>();
  for (const o of orgs) {
    if (o.enumerated < since) continue;
    const linked = new Map<string, { org: Org; how: string }>();
    for (const [k, how] of keys(o)) for (const x of index.get(k)!) if (x !== o && !linked.has(x.npi)) linked.set(x.npi, { org: x, how });
    const related = linked.size, here = placeKey(o.street, o.zip);
    if (HOSPITAL.test(tidy(`${o.name} ${o.parent}`))) { out.set(o.npi, { kind: "larger", reason: "Named like a hospital, health system or public agency", related }); continue; }
    if (related >= CHAIN) { out.set(o.npi, { kind: "larger", reason: `Linked to ${related} other registrations`, related }); continue; }
    const before = [...linked.values()].filter((x) => earlier(x.org, o)).sort((a, b) => (earlier(a.org, b.org) ? 1 : -1));
    const same = before.find((x) => here && placeKey(x.org.street, x.org.zip) === here), other = before[0];
    const say = (x: { org: Org; how: string }) => `${x.org.name} (registered ${x.org.enumerated.slice(0, 4)}) has ${x.how}`;
    out.set(o.npi, same ? { kind: "paperwork", reason: `At the same address, ${say(same)}`, related }
      : other ? { kind: "expanding", reason: `At another address, ${say(other)}`, related }
      : { kind: "new", reason: o.parent ? `No earlier registration found. Lists ${o.parent} as its parent` : "No earlier registration found with this name, official or phone", related });
  }
  return out;
}
