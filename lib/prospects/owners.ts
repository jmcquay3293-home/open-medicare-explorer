/** Groups practices that belong to one owner, for the established-practice list. */
import { ownerKeys, nameKey, HOSPITAL_NAME } from "./classify";
import { placeKey, type Org } from "./registry";

export interface Group { pac: string; name: string; states: string[]; npis: string[]; clinicians: { npi: string; sole: boolean }[] }
export interface Clinician { specialty: string; services: number }
export type OwnerType = "therapy" | "physician" | "hospital" | "other";
export interface Owner {
  id: string; name: string; dba: string; type: OwnerType; specialty: string; specialties: string[];
  clinicians: number; placed: number; services: number; mix: Record<string, number>;
  offices: number; entities: number; states: string[]; cities: string[];
  street: string; city: string; state: string; zip: string; phone: string; official: string; title: string; officialPhone: string;
  since: number | null; growing: number; customer: string; fit: string[]; pacs: string[]; npis: string[];
}

/** Customers Athelas names on its case-studies page, December 2026. A name match is a hint, not proof. */
const CUSTOMERS: [RegExp, string, string[]?][] = [
  [/^LATTIMORE\b/, "Lattimore"], [/^BUFFALO REHAB GROUP/, "Buffalo Rehab Group"], [/^RALEIGH ORTHOP/, "Raleigh Orthopaedic"], [/^FARNSWORTH ORTHOPEDIC/, "Farnsworth Orthopedic PT"],
  [/^MEIER AND MARSH/, "Meier & Marsh"], [/^OXFORD PHYSICAL THERAPY/, "Oxford Physical Therapy", ["KY", "OH"]], [/^(THE )?PHYSIO SHOP/, "The Physio Shop"], [/^CAPE COD REHAB/, "Cape Cod Rehab"],
  [/^ONE ?ACCORD\b/, "OneAccord"], [/^EVOLUTION PHYSICAL THERAPY/, "Evolution Physical Therapy", ["CA"]], [/^ORTHO ?PLUS\b/, "Ortho Plus"], [/^HILLSIDE FOOT/, "Hillside Foot & Ankle"],
  [/^ARIZONA UROLOGY/, "Arizona Urology", ["AZ"]], [/^FAMILY FIRST MEDICAL CENTER/, "Family First Medical Center"], [/^MEN S HEALTH BOSTON/, "Men's Health Boston"],
];
export const customerName = (name: string, states: string[]): string =>
  CUSTOMERS.find(([re, , only]) => re.test(nameKey(name)) && (!only || only.some((s) => states.includes(s))))?.[1] ?? "";

const THERAPY = new Set(["PT", "OT", "SLP"]), CARE = new Set(["POD", "ORTHO", "FM", "CARD", "GI", "URO"]);
/** Smaller owners are left out to save space. */
export const MIN_CLINICIANS = 3, SIZE: [number, number] = [5, 49];
/** More registrations than this on one phone number suggests a billing company's line, so it does not join owners. */
const SHARED_PHONE = 10;

const THERAPY_NAME = /\b(PHYSICAL THER\w*|OCCUPATIONAL THER\w*|SPEECH|THERAPY|THERAPIES|THERAPISTS?|REHAB\w*|PHYSIO\w*|PT|OT)\b/;
const CARE_NAME = /(ORTHOP|PODIATR|\bFOOT\b|\bANKLE\b|FAMILY (MEDICINE|PRACTICE|HEALTH|PHYSICIANS|CARE|MEDICAL)|CARDIO|\bHEART\b|GASTRO|DIGESTIVE|UROLOG|SPINE|SPORTS MED)/;
/**
 * What kind of business it is, from its own registration, or its name when that
 * says nothing useful. The clinicians alone cannot tell: we load only some
 * specialties, so a large multi-specialty clinic would look like a small one.
 */
function typeOf(names: string[], registered: string, size: number): OwnerType {
  // Small family practices often call themselves a medical center.
  if (names.some((n) => HOSPITAL_NAME.test(size < 50 ? n.replace(/MEDICAL CENTER/g, "") : n))) return "hospital";
  if (THERAPY.has(registered)) return "therapy";
  if (CARE.has(registered)) return "physician";
  return names.some((n) => THERAPY_NAME.test(n)) ? "therapy" : names.some((n) => CARE_NAME.test(n)) ? "physician" : "other";
}

class Sets {
  private up = new Map<string, string>();
  find(x: string): string { let r = x; while (this.up.has(r)) r = this.up.get(r)!; while (x !== r) { const n = this.up.get(x)!; this.up.set(x, r); x = n; } return r; }
  join(a: string, b: string) { const x = this.find(a), y = this.find(b); if (x !== y) this.up.set(x, y); }
}

/**
 * Joins groups by the same strong links the prospects list uses: legal name in
 * the state, official plus the official's phone, or phone. `growing` says
 * whether a registration was judged a likely expansion.
 */
export function buildOwners(groups: Group[], orgs: Map<string, Org>, people: Map<string, Clinician>, extra: (npi: string) => { place: string; city: string; state: string }[], growing: (npi: string) => boolean): Owner[] {
  const sets = new Sets(), byKey = new Map<string, string[]>();
  const add = (key: string, node: string) => { const l = byKey.get(key); if (l) l.push(node); else byKey.set(key, [node]); };
  for (const o of orgs.values()) for (const k of ownerKeys(o)) if (k.sure) add(k.key, `o${o.npi}`);
  for (const g of groups) {
    for (const n of g.npis) if (orgs.has(n)) sets.join(`g${g.pac}`, `o${n}`);
    for (const s of g.states) if (nameKey(g.name)) add(`n|${nameKey(g.name)}|${s}`, `g${g.pac}`);
  }
  for (const [key, nodes] of byKey) if (!key.startsWith("t|") || nodes.length <= SHARED_PHONE) for (const n of nodes) sets.join(nodes[0], n);

  const members = Map.groupBy(orgs.values(), (o) => sets.find(`o${o.npi}`)), owners: Owner[] = [];
  for (const [root, own] of Map.groupBy(groups, (g) => sets.find(`g${g.pac}`))) {
    const who = new Map<string, boolean>();
    for (const g of own) for (const c of g.clinicians) if (people.has(c.npi)) who.set(c.npi, (who.get(c.npi) ?? false) || c.sole);
    if (who.size < MIN_CLINICIANS) continue;
    const mix: Record<string, number> = {};
    let services = 0;
    for (const [npi, sole] of who) { const p = people.get(npi)!; mix[p.specialty] = (mix[p.specialty] ?? 0) + 1; if (sole) services += p.services; }
    const specialties = Object.keys(mix).sort((a, b) => mix[b] - mix[a] || a.localeCompare(b));
    const orgsHere = members.get(root) ?? [], bySize = [...own].sort((a, b) => b.clinicians.length - a.clinicians.length || (a.pac < b.pac ? -1 : 1)), main = bySize[0];
    const face = main.npis.map((n) => orgs.get(n)).find(Boolean) ?? orgsHere[0];
    const spots = orgsHere.flatMap((o) => [{ place: placeKey(o.street, o.zip), city: o.city, state: o.state }, ...extra(o.npi)]).filter((x) => x.place);
    const states = [...new Set([...spots.map((x) => x.state), ...own.flatMap((g) => g.states)])].filter(Boolean).sort();
    const names = [...own.map((g) => g.name), ...orgsHere.flatMap((o) => [o.name, o.parent])].filter(Boolean).map(nameKey);
    const years = orgsHere.map((o) => o.enumerated.slice(0, 4)).filter(Boolean).sort();
    owners.push({
      id: own.map((g) => g.pac).sort((a, b) => Number(a) - Number(b))[0], name: face?.name || main.name, dba: face?.dba ?? "",
      type: typeOf(names, face?.specialty ?? "", who.size), specialty: specialties[0], specialties,
      clinicians: who.size, placed: [...who.values()].filter(Boolean).length, services, mix,
      offices: new Set(spots.map((x) => x.place)).size, entities: own.length, states, cities: [...new Set(spots.map((x) => x.city.toUpperCase()))].filter(Boolean).sort(),
      street: [face?.street, face?.street2].filter(Boolean).join(", "), city: face?.city ?? "", state: face?.state ?? main.states[0] ?? "", zip: face?.zip ?? "", phone: face?.phone ?? "",
      official: face?.official ?? "", title: face?.title ?? "", officialPhone: face?.officialPhone ?? "", since: years.length ? Number(years[0]) : null,
      growing: orgsHere.filter((o) => growing(o.npi)).length,
      customer: [...own.map((g) => g.name), ...orgsHere.flatMap((o) => [o.name, o.dba])].map((n) => customerName(n, states)).find(Boolean) ?? "",
      fit: [], pacs: bySize.map((g) => g.pac), npis: orgsHere.map((o) => o.npi),
    });
  }
  // Volume is judged against owners of the same main specialty in the target size range.
  const half = new Map([...Map.groupBy(owners.filter((o) => o.clinicians >= SIZE[0] && o.clinicians <= SIZE[1]), (o) => o.specialty)].map(([s, l]) => [s, l.map((o) => o.services).sort((a, b) => a - b)[l.length >> 1]]));
  for (const o of owners) {
    if (o.offices >= 2) o.fit.push(`${o.offices} offices`);
    if (o.specialties.length >= 2) o.fit.push(`${o.specialties.length} specialties`);
    if (o.entities >= 2) o.fit.push(`${o.entities} billing groups`);
    if (o.services > 0 && o.services >= (half.get(o.specialty) ?? Infinity)) o.fit.push("High Medicare volume");
    if (o.growing > 0) o.fit.push("May be expanding");
  }
  return owners;
}
