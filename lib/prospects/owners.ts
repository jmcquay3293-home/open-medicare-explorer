/** Groups practices that belong to one owner, for the established-practice list. */
import { CARE_HOME_NAME, nameKey, HOSPITAL_NAME } from "./classify";
import { placeKey, type Org, type Person } from "./registry";

export interface Group { pac: string; name: string; states: string[]; npis: string[]; clinicians: { npi: string; sole: boolean }[] }
export interface Clinician { specialty: string; services: number }
export type OwnerType = "therapy" | "physician" | "hospital" | "care" | "other";
export interface Owner {
  id: string; name: string; dba: string; type: OwnerType; specialty: string; specialties: string[];
  clinicians: number; placed: number; services: number; mix: Record<string, number>;
  /** `possible`: addresses only one of its clinicians lists, or that another practice registered too. */
  offices: number; possible: number; entities: number; states: string[]; cities: string[];
  street: string; city: string; state: string; zip: string; phone: string; official: string; title: string; officialPhone: string;
  since: number | null; /** New NPIs under this practice's own phone number, as "npi date", newest first. `joinedPossible` shares only its address. */
  joined: string[]; joinedPossible: number; growing: number; customer: string; fit: string[]; pacs: string[]; npis: string[];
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

/** Nurse practitioners and PAs count toward size, but do not make a practice multi-specialty. */
export const APP = "APP";
const THERAPY = new Set(["PT", "OT", "SLP"]), CARE = new Set(["POD", "ORTHO", "FM", "CARD", "GI", "URO"]);
/** Smaller owners are left out to save space. */
export const MIN_CLINICIANS = 3, SIZE: [number, number] = [3, 49];
/** More registrations than this on one phone number suggests a billing company's line, so it does not join owners. */
const SHARED_PHONE = 10;

const THERAPY_NAME = /\b(PHYSICAL THER\w*|OCCUPATIONAL THER\w*|SPEECH|THERAPY|THERAPIES|THERAPISTS?|REHAB\w*|PHYSIO\w*|PT|OT)\b/;
const CARE_NAME = /(ORTHOP|PODIATR|\bFOOT\b|\bANKLE\b|FAMILY (MEDICINE|PRACTICE|HEALTH|PHYSICIANS|CARE|MEDICAL)|CARDIO|\bHEART\b|GASTRO|DIGESTIVE|UROLOG|SPINE|SPORTS MED)/;
/**
 * What kind of business it is, from its own registration, or its name when that
 * says nothing useful. The clinicians alone cannot tell: we load only some
 * specialties, so a large multi-specialty clinic would look like a small one.
 */
function typeOf(names: string[], registered: string, therapists: number): OwnerType {
  if (hospital(names[0]) || names.filter(hospital).length * 2 > names.length) return "hospital";
  if (names.some((n) => CARE_HOME_NAME.test(n))) return "care";
  if (THERAPY.has(registered) && therapists >= 0.5) return "therapy";
  if (CARE.has(registered)) return "physician";
  return names.some((n) => THERAPY_NAME.test(n)) && therapists >= 0.5 ? "therapy" : names.some((n) => CARE_NAME.test(n)) ? "physician" : "other";
}
/** Family practices sometimes call themselves a medical center. */
const hospital = (key: string) => HOSPITAL_NAME.test(/\bFAMILY\b/.test(key) ? key.replace(/MEDICAL CENTER/g, "") : key);

/** A hospital, university, nursing home or agency, going by a registered name. */
export const institution = (name: string) => { const key = nameKey(name); return hospital(key) || CARE_HOME_NAME.test(key); };

/** The first word of a name when it is a brand rather than a description. */
const PLAIN = new Set("PHYSICAL OCCUPATIONAL SPEECH THERAPY REHAB REHABILITATION ORTHOPEDIC ORTHOPAEDIC ORTHOPEDICS PODIATRY FOOT ANKLE FAMILY FAMILIES CARDIOLOGY CARDIOVASCULAR HEART GASTROENTEROLOGY DIGESTIVE UROLOGY UROLOGICAL MEDICAL MEDICINE HEALTH HEALTHCARE CENTER CENTERS ASSOCIATES ASSOCIATED ADVANCED COMMUNITY PROFESSIONAL PRIMARY COMPLETE COMPREHENSIVE SPORTS SPINE SURGICAL SURGERY HAND PAIN CENTRAL NORTH SOUTH EAST WEST NEW SAINT ST FIRST AMERICAN NATIONAL UNITED CARE CLINIC GROUP DOCTORS PHYSICIANS TOTAL PREMIER ELITE".split(" "));
const brand = (o: Org) => { const w = nameKey(o.name).split(" ")[0]; return w.length >= 3 && !PLAIN.has(w) ? w : ""; };

class Sets {
  private up = new Map<string, string>();
  find(x: string): string { let r = x; while (this.up.has(r)) r = this.up.get(r)!; while (x !== r) { const n = this.up.get(x)!; this.up.set(x, r); x = n; } return r; }
  join(a: string, b: string) { const x = this.find(a), y = this.find(b); if (x !== y) this.up.set(x, y); }
}

/**
 * Joins groups that belong to one owner. Every link is followed through to the
 * next, so a weak one would chain strangers together: the first version joined
 * 2,709 groups that way. So only these count: a registration in common, the
 * same legal name in the same state, the same official with the same phone, or
 * the same practice phone in one state plus the same official or brand.
 * Hospitals join by name only. `growing` says whether a registration was judged
 * a likely expansion.
 */
/** How far back a clinician's first registration still counts as recent. */
export const RECENT_DAYS = 180;
export interface Spot { place: string; city: string; state: string; phone?: string }
export function buildOwners(groups: Group[], orgs: Map<string, Org>, people: Map<string, Clinician>, extra: (npi: string) => Spot[], growing: (npi: string) => boolean, worksAt: (npi: string) => Spot | undefined = () => undefined, recent: Person[] = []): Owner[] {
  const sets = new Sets(), byKey = new Map<string, string[]>();
  const add = (key: string, node: string) => { const l = byKey.get(key); if (l) l.push(node); else byKey.set(key, [node]); };
  const phones = new Map<string, Org[]>();
  for (const o of orgs.values()) {
    const node = `o${o.npi}`, name = nameKey(o.name), official = nameKey(o.official);
    if (name) add(`n|${name}|${o.state}`, node);
    if (hospital(name) || hospital(nameKey(o.parent))) continue;
    if (official.includes(" ") && o.officialPhone) add(`p|${official}|${o.officialPhone}`, node);
    if (o.phone) phones.set(`${o.phone}|${o.state}`, [...(phones.get(`${o.phone}|${o.state}`) ?? []), o]);
  }
  for (const [phone, list] of phones) if (list.length <= SHARED_PHONE) for (const o of list) {
    if (nameKey(o.official).includes(" ")) add(`t|${phone}|${nameKey(o.official)}`, `o${o.npi}`);
    if (brand(o)) add(`b|${phone}|${brand(o)}`, `o${o.npi}`);
  }
  for (const g of groups) {
    const known = g.npis.filter((n) => orgs.has(n));
    for (const n of known) sets.join(`g${g.pac}`, `o${n}`);
    if (known.length === 0 && g.states.length === 1 && nameKey(g.name)) add(`n|${nameKey(g.name)}|${g.states[0]}`, `g${g.pac}`);
  }
  for (const nodes of byKey.values()) for (const n of nodes) sets.join(nodes[0], n);

  const members = Map.groupBy(orgs.values(), (o) => sets.find(`o${o.npi}`)), owners: Owner[] = [];
  const spotsOf = (o: Org): Spot[] => [{ place: placeKey(o.street, o.zip), city: o.city, state: o.state, phone: o.phone }, ...extra(o.npi)].filter((x) => x.place);
  /** Which owner registered an address. Null when more than one did. */
  const registrant = new Map<string, string | null>(), line = new Map<string, string | null>();
  const claim = (m: Map<string, string | null>, key: string, root: string) => m.set(key, m.has(key) && m.get(key) !== root ? null : root);
  for (const [root, list] of members) for (const o of list) for (const { place, phone } of spotsOf(o)) { claim(registrant, place, root); if (phone) claim(line, phone, root); }
  const byPhone = Map.groupBy(recent.filter((p) => line.get(p.phone)), (p) => line.get(p.phone)!), byPlace = Map.groupBy(recent, (p) => p.place);
  for (const [root, own] of Map.groupBy(groups, (g) => sets.find(`g${g.pac}`))) {
    const who = new Map<string, boolean>();
    for (const g of own) for (const c of g.clinicians) if (people.has(c.npi)) who.set(c.npi, (who.get(c.npi) ?? false) || c.sole);
    if (who.size < MIN_CLINICIANS) continue;
    const mix: Record<string, number> = {};
    let services = 0;
    for (const [npi, sole] of who) { const p = people.get(npi)!; mix[p.specialty] = (mix[p.specialty] ?? 0) + 1; if (sole) services += p.services; }
    const specialties = Object.keys(mix).sort((a, b) => Number(a === APP) - Number(b === APP) || mix[b] - mix[a] || a.localeCompare(b)), stated = who.size - (mix[APP] ?? 0);
    const orgsHere = members.get(root) ?? [], bySize = [...own].sort((a, b) => b.clinicians.length - a.clinicians.length || (a.pac < b.pac ? -1 : 1)), main = bySize[0];
    const face = main.npis.map((n) => orgs.get(n)).find(Boolean) ?? orgsHere[0];
    const spots = orgsHere.flatMap(spotsOf), listed = new Set(spots.map((x) => x.place)), others = new Map<string, { spot: Spot; n: number }>();
    // Practices rarely register every office, but their clinicians list where they work. Only those who bill nowhere else can speak for the practice.
    for (const [npi, sole] of who) {
      const spot = sole ? worksAt(npi) : undefined;
      if (!spot?.place || listed.has(spot.place)) continue;
      const x = others.get(spot.place);
      if (x) x.n++; else others.set(spot.place, { spot, n: 1 });
    }
    // One clinician's address can be a home or an old job, and a competitor's address is probably an old job for two.
    const shared = [...others.values()].filter((x) => x.n >= 2 && !registrant.has(x.spot.place));
    spots.push(...shared.map((x) => x.spot));
    // Someone new in the practice's own field. Its phone number is good evidence; its address is not, because buildings are shared.
    const therapy = specialties.some((x) => THERAPY.has(x)), suits = (p: Person) => mix[p.specialty] > 0 || (therapy && THERAPY.has(p.specialty));
    const joined = (byPhone.get(root) ?? []).filter(suits).sort((a, b) => b.enumerated.localeCompare(a.enumerated) || a.npi.localeCompare(b.npi)), sure = new Set(joined.map((p) => p.npi));
    const nearby = [...new Set(spots.map((x) => x.place))].filter((x) => registrant.get(x) !== null).flatMap((x) => byPlace.get(x) ?? []).filter((p) => !sure.has(p.npi) && suits(p));
    // Clinicians also bill from other states, so those count only when no office is on file.
    const states = [...new Set(spots.length ? spots.map((x) => x.state) : own.flatMap((g) => g.states))].filter(Boolean).sort();
    const names = [face?.name || main.name, ...own.map((g) => g.name), ...orgsHere.flatMap((o) => [o.name, o.parent])].filter(Boolean).map(nameKey);
    const years = orgsHere.map((o) => o.enumerated.slice(0, 4)).filter(Boolean).sort();
    owners.push({
      id: own.map((g) => g.pac).sort((a, b) => Number(a) - Number(b))[0], name: face?.name || main.name, dba: face?.dba ?? "",
      type: typeOf(names, face?.specialty ?? "", specialties.filter((x) => THERAPY.has(x)).reduce((n, x) => n + mix[x], 0) / Math.max(stated, 1)), specialty: specialties[0], specialties,
      clinicians: who.size, placed: [...who.values()].filter(Boolean).length, services, mix,
      offices: new Set(spots.map((x) => x.place)).size, possible: others.size - shared.length, entities: own.length, states, cities: [...new Set(spots.map((x) => x.city.toUpperCase()))].filter(Boolean).sort(),
      street: [face?.street, face?.street2].filter(Boolean).join(", "), city: face?.city ?? "", state: face?.state ?? main.states[0] ?? "", zip: face?.zip ?? "", phone: face?.phone ?? "",
      official: face?.official ?? "", title: face?.title ?? "", officialPhone: face?.officialPhone ?? "", since: years.length ? Number(years[0]) : null,
      joined: joined.map((p) => `${p.npi} ${p.enumerated}`), joinedPossible: nearby.length, growing: orgsHere.filter((o) => growing(o.npi)).length,
      customer: [...own.map((g) => g.name), ...orgsHere.flatMap((o) => [o.name, o.dba])].map((n) => customerName(n, states)).find(Boolean) ?? "",
      fit: [], pacs: bySize.map((g) => g.pac), npis: orgsHere.map((o) => o.npi),
    });
  }
  // Volume is judged against owners of the same main specialty in the target size range whose billing we can mostly place.
  const half = new Map([...Map.groupBy(owners.filter((o) => o.clinicians >= SIZE[0] && o.clinicians <= SIZE[1] && o.placed * 2 >= o.clinicians), (o) => o.specialty)].map(([s, l]) => [s, l.map((o) => o.services).sort((a, b) => a - b)[l.length >> 1]]));
  for (const o of owners) {
    // A physician practice can bill a great deal from one office, so offices say little about it.
    if (o.type === "therapy" && o.offices >= 2) o.fit.push(`${o.offices} offices`);
    if (o.services > 0 && o.services >= (half.get(o.specialty) ?? Infinity)) o.fit.push("High Medicare volume");
    if (o.growing > 0) o.fit.push("May be expanding");
  }
  return owners;
}
