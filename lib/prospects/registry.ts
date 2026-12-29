/** Reads lines of the NPPES registry file. Columns are found by title, never by position. */
import { specialtyOf } from "./specialties";

export interface Org {
  npi: string; name: string; dba: string; specialty: string;
  street: string; street2: string; city: string; state: string; zip: string; phone: string;
  official: string; title: string; officialPhone: string; parent: string;
  enumerated: string; updated: string; // YYYY-MM-DD
}
export interface Person { npi: string; specialty: string; place: string; city: string; state: string; phone: string; enumerated: string; updated: string; unit: string }
export interface Place { npi: string; street: string; city: string; state: string; zip: string; phone: string }

/** Every field is quoted, so the text between `","` marks is one field. */
export function splitLine(line: string): string[] {
  const f = line.replace(/\r$/, "").slice(1, -1).split('","');
  return line.includes('""') ? f.map((x) => x.replace(/""/g, '"')) : f;
}
const clean = (s: string | undefined) => { const t = (s ?? "").replace(/\s+/g, " ").trim(); return /^<?(unavail|n\/?a|none)>?$/i.test(t) || t === "--" ? "" : t; };
const iso = (d: string) => (/^\d\d\/\d\d\/\d{4}$/.test(d) ? `${d.slice(6)}-${d.slice(0, 2)}-${d.slice(3, 5)}` : "");
const digits = (s: string) => { const d = s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? d : ""; };

/** Street and ZIP without the suite, so two suites in one building match. */
export function placeKey(street: string, zip: string): string {
  const s = street.toUpperCase().replace(/[.,]/g, " ").replace(/(?:\s|^)(?:STE|SUITE|UNIT|APT|FL|FLOOR|RM|ROOM|BLDG|BUILDING|#).*$/, "")
    .replace(/\b(STREET|AVENUE|ROAD|DRIVE|BOULEVARD|LANE|PARKWAY|HIGHWAY|COURT|PLACE|NORTH|SOUTH|EAST|WEST)\b/g, (w) => SHORT[w]).replace(/[^A-Z0-9]+/g, " ").trim();
  return s && zip ? `${s}|${zip.slice(0, 5)}` : "";
}
/** The suite, floor or room, or '' when the address gives none. */
export const unitOf = (address: string): string => /(?:\b(?:STE|SUITE|UNIT|APT|FL|FLOOR|RM|ROOM)\b\.?|#)[\s#.]*([A-Z0-9-]+)/.exec(address.toUpperCase())?.[1] ?? "";
const SHORT: Record<string, string> = { STREET: "ST", AVENUE: "AVE", ROAD: "RD", DRIVE: "DR", BOULEVARD: "BLVD", LANE: "LN", PARKWAY: "PKWY", HIGHWAY: "HWY", COURT: "CT", PLACE: "PL", NORTH: "N", SOUTH: "S", EAST: "E", WEST: "W" };

export function registryReader(header: string) {
  const titles = splitLine(header), at = new Map(titles.map((t, i) => [t, i]));
  const col = (t: string) => { const i = at.get(t); if (i === undefined) throw new Error(`Registry column missing: ${t}`); return i; };
  const loc = "Provider Business Practice Location Address";
  const c = {
    npi: col("NPI"), type: col("Entity Type Code"), name: col("Provider Organization Name (Legal Business Name)"), dba: col("Provider Other Organization Name"),
    street: col("Provider First Line Business Practice Location Address"), street2: col("Provider Second Line Business Practice Location Address"),
    city: col(`${loc} City Name`), state: col(`${loc} State Name`), zip: col(`${loc} Postal Code`), phone: col(`${loc} Telephone Number`),
    enumerated: col("Provider Enumeration Date"), updated: col("Last Update Date"), off: col("NPI Deactivation Date"), on: col("NPI Reactivation Date"),
    oLast: col("Authorized Official Last Name"), oFirst: col("Authorized Official First Name"), oTitle: col("Authorized Official Title or Position"), oPhone: col("Authorized Official Telephone Number"),
    parent: col("Parent Organization LBN"),
    tax: Array.from({ length: 15 }, (_, i) => [col(`Healthcare Provider Taxonomy Code_${i + 1}`), col(`Healthcare Provider Primary Taxonomy Switch_${i + 1}`)] as const),
  };
  /** Null when the record is not active, or its main specialty is not one we follow and `any` is not set. */
  return (line: string, any = false): { org: Org } | { person: Person } | null => {
    const f = splitLine(line);
    if (f.length !== titles.length) throw new Error(`Registry line has ${f.length} fields, expected ${titles.length}`);
    if (f[c.off] && !f[c.on]) return null;
    const used = c.tax.filter(([t]) => f[t]);
    const main = used.find(([, p]) => f[p] === "Y") ?? used[0], specialty = main ? specialtyOf(f[main[0]]) : null;
    if (!specialty && !any) return null;
    const street = clean(f[c.street]), zip = f[c.zip].slice(0, 5);
    if (f[c.type] === "1" && specialty) return { person: { npi: f[c.npi], specialty, place: placeKey(street, zip), city: clean(f[c.city]), state: clean(f[c.state]), phone: digits(f[c.phone]), enumerated: iso(f[c.enumerated]), updated: iso(f[c.updated]), unit: unitOf(`${street} ${clean(f[c.street2])}`) } };
    if (f[c.type] !== "2") return null;
    return { org: {
      npi: f[c.npi], name: clean(f[c.name]), dba: clean(f[c.dba]), specialty: specialty ?? "", street, street2: clean(f[c.street2]), city: clean(f[c.city]), state: clean(f[c.state]), zip,
      phone: digits(f[c.phone]), official: [clean(f[c.oFirst]), clean(f[c.oLast])].filter(Boolean).join(" "), title: clean(f[c.oTitle]), officialPhone: digits(f[c.oPhone]),
      parent: clean(f[c.parent]), enumerated: iso(f[c.enumerated]), updated: iso(f[c.updated]),
    } };
  };
}

export function placeReader(header: string) {
  const titles = splitLine(header);
  const col = (re: RegExp) => { const i = titles.findIndex((t) => re.test(t)); if (i < 0) throw new Error(`Location column missing: ${re}`); return i; };
  const c = { npi: col(/^NPI$/), street: col(/Address Line 1/), city: col(/City Name/), state: col(/State Name/), zip: col(/Postal Code/), phone: col(/Telephone Number/) };
  return (line: string): Place => {
    const f = splitLine(line);
    return { npi: f[c.npi], street: clean(f[c.street]), city: clean(f[c.city]), state: clean(f[c.state]), zip: (f[c.zip] ?? "").slice(0, 5), phone: digits(f[c.phone] ?? "") };
  };
}
