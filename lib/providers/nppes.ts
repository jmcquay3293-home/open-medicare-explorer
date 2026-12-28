import "server-only";
import { splitName } from "./npi";

/** Live client for the NPPES NPI Registry API, version 2.1. No key needed. */
const API = "https://npiregistry.cms.hhs.gov/api/";

interface RawAddress { address_1?: string; address_2?: string; address_purpose?: string; city?: string; state?: string; postal_code?: string; telephone_number?: string }
interface RawResult {
  number: string | number; enumeration_type?: string;
  basic?: Record<string, string | undefined>;
  addresses?: RawAddress[]; practiceLocations?: RawAddress[];
  taxonomies?: { code?: string; desc?: string; primary?: boolean; state?: string; license?: string }[];
  other_names?: { organization_name?: string; first_name?: string; last_name?: string; type?: string }[];
}

export interface Address { line: string; city: string; state: string; zip: string; phone: string | null }
export interface Provider {
  npi: string; kind: "individual" | "organization"; name: string; credential: string | null; active: boolean;
  enumerated: string | null; updated: string | null; parent: string | null; otherNames: string[];
  specialties: { name: string; code: string; primary: boolean; states: string[] }[];
  /** Practice locations only. Mailing addresses are left out because some are homes. */
  locations: Address[];
}

const text = (s: string | undefined) => (s && s !== "--" ? s.trim() : "");

function address(a: RawAddress): Address {
  return {
    line: [text(a.address_1), text(a.address_2)].filter(Boolean).join(", "), city: text(a.city), state: text(a.state),
    zip: text(a.postal_code).slice(0, 5), phone: text(a.telephone_number) || null,
  };
}

export function toProvider(r: RawResult): Provider {
  const b = r.basic ?? {};
  const individual = r.enumeration_type === "NPI-1";
  const specialties = new Map<string, Provider["specialties"][number]>();
  for (const t of r.taxonomies ?? []) {
    const code = text(t.code), had = specialties.get(code);
    if (had) { had.primary ||= !!t.primary; if (t.state && !had.states.includes(t.state)) had.states.push(t.state); }
    else specialties.set(code, { name: text(t.desc) || `Specialty code ${code}`, code, primary: !!t.primary, states: t.state ? [t.state] : [] });
  }
  return {
    npi: String(r.number), kind: individual ? "individual" : "organization",
    name: individual
      ? [b.first_name, b.middle_name, b.last_name, b.name_suffix].map(text).filter(Boolean).join(" ")
      : text(b.organization_name) || text(b.name),
    credential: text(b.credential) || null, active: b.status === "A",
    enumerated: text(b.enumeration_date) || null, updated: text(b.last_updated) || null,
    parent: text(b.parent_organization_legal_business_name) || null,
    otherNames: [...new Set((r.other_names ?? []).map((o) => text(o.organization_name) || [text(o.first_name), text(o.last_name)].filter(Boolean).join(" ")).filter(Boolean))],
    specialties: [...specialties.values()].sort((a, z) => +z.primary - +a.primary),
    locations: [...(r.addresses ?? []).filter((a) => a.address_purpose === "LOCATION"), ...(r.practiceLocations ?? [])].map(address),
  };
}

async function call(params: Record<string, string>): Promise<Provider[]> {
  const res = await fetch(`${API}?${new URLSearchParams({ version: "2.1", ...params })}`, {
    next: { revalidate: 86_400 }, signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`NPPES answered ${res.status}`);
  const body = (await res.json()) as { results?: RawResult[]; Errors?: { description?: string }[] };
  if (body.Errors) throw new Error(`NPPES: ${body.Errors.map((e) => e.description).join("; ")}`);
  return (body.results ?? []).map(toProvider);
}

/** Null when the registry does not list it: never issued, or deactivated. */
export const getProvider = async (npi: string): Promise<Provider | null> => (await call({ number: npi }))[0] ?? null;

export const SEARCH_LIMIT = 50;

/** Looks for people and organizations together, since a typed name could be either. */
export async function searchProviders(name: string, state: string): Promise<{ providers: Provider[]; more: boolean }> {
  const where: Record<string, string> = { limit: String(SEARCH_LIMIT), ...(state ? { state } : {}) };
  const org = name.replace(/[^\p{L}\p{N}'&. -]/gu, " ").replace(/\s+/g, " ").trim();
  const searches = [
    ...splitName(name).map((n) => call({ ...where, enumeration_type: "NPI-1", last_name: n.last, ...(n.first ? { first_name: n.first.length > 1 ? `${n.first}*` : n.first } : {}) })),
    call({ ...where, enumeration_type: "NPI-2", organization_name: `${org}*` }),
  ];
  const done = await Promise.allSettled(searches);
  const ok = done.flatMap((d) => (d.status === "fulfilled" ? [d.value] : []));
  if (ok.length === 0) throw (done[0] as PromiseRejectedResult).reason;
  const unique = new Map(ok.flat().map((p) => [p.npi, p]));
  return { providers: [...unique.values()], more: ok.some((r) => r.length >= SEARCH_LIMIT) };
}
