/** Finds the practice a newly registered clinician belongs to. */
import { nameKey } from "./classify";
import { institution, type Owner } from "./owners";
import { placeKey, unitOf, type Org, type Person } from "./registry";
import { clinicOf } from "./specialties";

export interface Match { name: string; npi: string; owner: string | null; sure: boolean; /** A hospital, nursing home or similar, so not a sales lead. */ institution: boolean }

/**
 * A phone number or address counts only when a single practice registered it, or
 * when both together point to one. Two different suites are two different tenants.
 * The practice must also be in the clinician's field: therapists go with any
 * therapy practice, and physicians with their own specialty or a facility.
 */
export function matchNewcomers(recent: Person[], orgs: Map<string, Org>, owners: Owner[], extra: (npi: string) => { place: string; phone: string }[]): Map<string, Match> {
  const ownerOf = new Map(owners.flatMap((o) => o.npis.map((n) => [n, o] as const)));
  const phones = new Map<string, Org[]>(), places = new Map<string, Org[]>();
  const add = (m: Map<string, Org[]>, key: string, o: Org) => { if (!key) return; const l = m.get(key); if (!l) m.set(key, [o]); else if (!l.includes(o)) l.push(o); };
  for (const o of orgs.values()) for (const x of [{ place: placeKey(o.street, o.zip), phone: o.phone }, ...extra(o.npi)]) { add(phones, x.phone, o); add(places, x.place, o); }
  const who = (o: Org) => ownerOf.get(o.npi)?.id ?? nameKey(o.name);
  const suits = (p: Person, o: Org) => {
    if (ownerOf.get(o.npi)?.mix[p.specialty]) return true;
    const mine = clinicOf(p.specialty)?.id, theirs = clinicOf(o.specialty)?.id;
    return p.specialty === o.specialty || (mine === "therapy" ? theirs === "therapy" : theirs === "facility");
  };
  const only = (p: Person, list: Org[] | undefined) => (list && new Set(list.map(who)).size === 1 ? list.find((o) => suits(p, o)) : undefined);
  const school = (o: Org) => /\b(UNIVERSITY|COLLEGE|SCHOOL)\b/i.test(o.name); // new graduates often register the school's address
  const units = (o: Org) => unitOf(`${o.street} ${o.street2}`);
  const out = new Map<string, Match>();
  for (const p of recent) {
    const dialed = p.phone ? phones.get(p.phone) : undefined, near = p.place ? places.get(p.place) : undefined;
    const call = only(p, dialed) ?? only(p, dialed?.filter((x) => near?.includes(x)));
    const o = call ?? only(p, near?.filter((x) => { const u = units(x); return !school(x) && (!u || !p.unit || u === p.unit || placeKey(x.street, x.zip) !== p.place); }));
    if (o) { const owner = ownerOf.get(o.npi); out.set(p.npi, { name: owner?.name ?? o.name, npi: o.npi, owner: owner?.id ?? null, sure: call !== undefined, institution: owner ? owner.type === "hospital" || owner.type === "care" : institution(o.name) }); }
  }
  return out;
}
