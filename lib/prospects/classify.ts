import { placeKey, type Org } from "./registry";
import { clinicOf } from "./specialties";

export type Kind = "new" | "expanding" | "paperwork" | "larger" | "doubtful";
export interface Verdict { kind: Kind; reason: string; related: number }

/** This many linked registrations means a chain or a hospital, not an independent practice. */
export const CHAIN = 10;
export const HOSPITAL_NAME = /\b(HOSPITALS?|HEALTH ?SYSTEMS?|MEDICAL CENTER|UNIVERSITY|HEALTHCARE SYSTEM|REGIONAL HEALTH|COUNTY OF|DEPARTMENT OF|STATE OF|VETERANS)\b/;
const SUFFIX = /\b(LLC|L L C|PLLC|P L L C|INC|INCORPORATED|CORP|CORPORATION|CO|LTD|LLP|LP|PC|P C|PA|P A|PSC|APC|SC|PLC|THE)\b/g;

const tidy = (s: string) => s.toUpperCase().replace(/&/g, " AND ").replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
export const nameKey = (s: string) => tidy(tidy(s).replace(SUFFIX, " "));

// Words that describe a practice or a place, so they do not make a brand.
const COMMON = new Set("A AN AND AT BY FOR IN OF ON MY OUR YOUR PT OT SLP DPT PHYSICAL OCCUPATIONAL SPEECH LANGUAGE PATHOLOGY THERAPY THERAPIST THERAPISTS THERAPEUTICS REHAB REHABILITATION ORTHOPEDIC ORTHOPAEDIC ORTHOPEDICS ORTHOPAEDICS PODIATRY PODIATRIC FOOT ANKLE FAMILY FAMILIES CARDIOLOGY CARDIOVASCULAR HEART VASCULAR GASTROENTEROLOGY DIGESTIVE UROLOGY MEDICAL MEDICINE HEALTH HEALTHCARE WELLNESS FITNESS CENTER CENTERS ASSOCIATES ADVANCED COMMUNITY PROFESSIONAL PRIMARY COMPLETE COMPREHENSIVE SPORTS SPORT SPINE SURGICAL SURGERY HAND PAIN CENTRAL NORTH SOUTH EAST WEST NEW SAINT ST FIRST AMERICAN NATIONAL UNITED CARE URGENT WALK CLINIC CLINICS GROUP DOCTORS PHYSICIANS PHYSICIAN PRACTICE SERVICES SERVICE SOLUTIONS SPECIALISTS SPECIALIST TOTAL PREMIER ELITE PEDIATRIC PEDIATRICS KIDS CHILDREN MANAGEMENT PARTNERS PERFORMANCE MOBILE HOME INTEGRATED INTEGRATIVE HOLISTIC MOVEMENT PELVIC MD DO DR DPM BRONX BROOKLYN QUEENS MANHATTAN STATEN ISLAND LONG YORK JERSEY NYC".split(" "));
/** The part of a name shared by a chain's locations. Two distinctive words or more, or ''. */
export function brandKey(o: Org): string {
  const own = new Set(tidy(o.city).split(" ")), words = nameKey(o.name).split(" ").filter((w) => !own.has(w) && w !== o.state);
  const telling = words.filter((w) => w.length > 2 && !COMMON.has(w));
  return telling.length >= 2 ? telling.join(" ") : "";
}

// Since mid-2026 most "urgent care" registrations have gone to companies with names like a supply,
// billing or trading business. So an urgent care has to be named like a clinic to count as a lead.
const CLINIC_NAME = /\b(URGENT|WALK ?IN|IMMEDIATE|CLINICS?|PHYSICIANS?|DOCTORS?|MD|M D|FAMILY|PEDIATRICS?|AFTER HOURS|EXPRESS CARE|QUICK CARE|MEDICAL (GROUP|CENTER|ASSOCIATES|CARE)|PLLC|P L L C|PC|P C|PA|P A)\b/;
const OTHER_BUSINESS = /\b(SUPPL\w*|DME|LABS?|LABORATOR\w*|DIAGNOSTICS?|BILLING|BILLER|LOGISTICS?|TRANSPORT\w*|TRUCKING|TRADING|MEDIA|MARKETING|MOVERS|EQUIPMENT|CONSULTING|SOLUTIONS|STAFFING|ORTHOTICS)\b/;
export const namedLikeClinic = (name: string) => { const n = tidy(name); return CLINIC_NAME.test(n) && !OTHER_BUSINESS.test(n); };

/**
 * The ways two registrations can belong to one owner. A shared address alone is
 * not one: buildings hold many practices. `sure` links count toward the owner's
 * size. A matching official name alone does not, because two people can share it.
 */
function ownerKeys(o: Org): { key: string; how: string; sure: boolean }[] {
  const out: { key: string; how: string; sure: boolean }[] = [], name = nameKey(o.name), official = tidy(o.official);
  if (name) out.push({ key: `n|${name}|${o.state}`, how: "the same legal name", sure: true });
  if (official.includes(" ") && o.officialPhone) out.push({ key: `p|${official}|${o.officialPhone}`, how: `the same official, ${o.official}`, sure: true });
  if (o.phone) out.push({ key: `t|${o.phone}`, how: "the same phone number", sure: true });
  const brand = brandKey(o);
  if (brand) out.push({ key: `b|${brand}|${o.state}|${clinicOf(o.specialty)?.id}`, how: "a similar name", sure: false });
  if (official.includes(" ")) out.push({ key: `o|${official}|${o.state}|${o.specialty}`, how: `an official with the same name, ${o.official}`, sure: false });
  return out;
}

export interface Linked { org: Org; how: string; sure: boolean }
/** Finds every other registration linked directly to one. Sure links are tried first, so `how` names the strongest. */
export function linker(orgs: Org[]): (o: Org) => Linked[] {
  const index = new Map<string, Org[]>();
  for (const o of orgs) for (const { key } of ownerKeys(o)) { const l = index.get(key); if (l) l.push(o); else index.set(key, [o]); }
  return (o) => {
    const out = new Map<string, Linked>();
    for (const { key, how, sure } of ownerKeys(o)) for (const x of index.get(key) ?? []) if (x.npi !== o.npi && !out.has(x.npi)) out.set(x.npi, { org: x, how, sure });
    return [...out.values()];
  };
}

export interface OwnerSize {
  /** Same-specialty clinicians registered at any of the owner's addresses. */
  clinicians: number; sites: number;
  /** Therapists CMS ties to the owner's practices. Null when none of them is in our Medicare data. */
  medicare: number | null;
  /** Registrations that might be the same owner's, but only share an official's name. Not counted. */
  possible: number;
  /** The larger of the two counts. Null when unknown: nobody on file, or just one person and a possible second practice. */
  size: number | null;
}
/** Sizes the owner, not the address. A person registers one main address, so nobody is counted twice. */
export function sizeOwner(o: Org, linked: Linked[], extra: (npi: string) => string[], at: (place: string, specialty: string) => number, medicareOf: (npis: string[]) => number | null): OwnerSize {
  const own = [o, ...linked.filter((l) => l.sure).map((l) => l.org)], sites = new Set<string>(), counted = new Set<string>();
  let clinicians = 0;
  for (const x of own) for (const place of [placeKey(x.street, x.zip), ...extra(x.npi)]) {
    if (!place) continue;
    sites.add(place);
    const k = `${place}|${x.specialty}`;
    if (!counted.has(k)) { counted.add(k); clinicians += at(place, x.specialty); }
  }
  const medicare = medicareOf(own.map((x) => x.npi)), possible = linked.filter((l) => !l.sure).length, best = Math.max(clinicians, medicare ?? 0);
  return { clinicians, sites: sites.size, medicare, possible, size: best === 0 || (best === 1 && possible > 0) ? null : best };
}

const yearBefore = (iso: string) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;

/**
 * Judges each organization registered since `since` against everything registered
 * before it. `extra` gives the other addresses a registration lists: an office its
 * owner already listed is not a new one just because it got its own NPI. `inUse`
 * gives the date a clinician in the field already listed the practice's phone.
 * "Expanding" needs an owner at least a year old: several sites registered
 * together are a new owner, not a growing one.
 */
export function classify(orgs: Org[], since: string, links = linker(orgs), extra: (npi: string) => string[] = () => [], inUse: (o: Org) => string | null = () => null): Map<string, Verdict> {
  const earlier = (a: Org, b: Org) => a.enumerated < b.enumerated || (a.enumerated === b.enumerated && a.npi < b.npi);
  const out = new Map<string, Verdict>();
  for (const o of orgs) {
    if (o.enumerated < since) continue;
    const linked = links(o), related = linked.length, here = placeKey(o.street, o.zip), old = yearBefore(o.enumerated);
    if (HOSPITAL_NAME.test(tidy(`${o.name} ${o.parent}`))) { out.set(o.npi, { kind: "larger", reason: "Named like a hospital, health system or public agency", related }); continue; }
    if (o.specialty === "UC" && !namedLikeClinic(o.name)) { out.set(o.npi, { kind: "doubtful", reason: "Registered as an urgent care, but the name does not describe a clinic", related }); continue; }
    if (related >= CHAIN) { out.set(o.npi, { kind: "larger", reason: `Linked to ${related} other registrations`, related }); continue; }
    // Certain links first, then the oldest, which says most about how long the owner has been around.
    const before = linked.filter((x) => earlier(x.org, o)).sort((a, b) => +b.sure - +a.sure || (earlier(a.org, b.org) ? -1 : 1));
    const same = before.find((x) => here && placeKey(x.org.street, x.org.zip) === here), listed = before.find((x) => here && extra(x.org.npi).includes(here));
    const settled = before.find((x) => x.org.enumerated <= old), recent = before[0], used = settled ? null : inUse(o);
    const say = (x: Linked) => `${x.org.name} (registered ${x.org.enumerated.slice(0, 4)}) has ${x.how}${x.sure ? "" : ". A possible match only"}`;
    out.set(o.npi, same ? { kind: "paperwork", reason: `At the same address, ${say(same)}`, related }
      : listed ? { kind: "paperwork", reason: `Not a new address: ${listed.org.name} (registered ${listed.org.enumerated.slice(0, 4)}) already lists it`, related }
      : settled ? { kind: "expanding", reason: `At another address, ${say(settled)}`, related }
      : used && used <= old ? { kind: "paperwork", reason: `A clinician already listed this phone number in ${used.slice(0, 4)}, so this looks like an existing practice with a new company`, related }
      : recent ? { kind: "new", reason: `A new owner with more than one site. At another address, ${say(recent)}`, related }
      : { kind: "new", reason: o.parent ? `No earlier registration found. Lists ${o.parent} as its parent` : "No earlier registration found with this name, official or phone", related });
  }
  return out;
}
