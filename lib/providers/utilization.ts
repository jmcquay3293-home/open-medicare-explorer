import "server-only";

/** Live client for CMS's by-provider-and-service data on data.cms.gov. No key needed. */
export interface ServiceRow {
  code: string; description: string; drug: boolean; facility: boolean;
  patients: number; services: number; avgCharge: number; avgAllowed: number; avgPaid: number;
}
export interface Utilization { rows: ServiceRow[]; specialty: string; zip: string; city: string; state: string; participating: boolean; truncated: boolean }

const PAGE = 5000; // the API's maximum

function num(row: Record<string, unknown>, field: string): number {
  const v = row[field];
  // A blank must never become 0: that would turn a missing price into a free one.
  if (v === undefined || v === null || String(v).trim() === "" || !Number.isFinite(Number(v)))
    throw new Error(`data.cms.gov: ${field} is missing or not a number`);
  return Number(v);
}

export function toUtilization(raw: Record<string, unknown>[]): Utilization | null {
  if (raw.length === 0) return null;
  const s = (r: Record<string, unknown>, f: string) => String(r[f] ?? "").trim();
  const first = raw[0];
  return {
    specialty: s(first, "Rndrng_Prvdr_Type"), zip: s(first, "Rndrng_Prvdr_Zip5").padStart(5, "0"),
    city: s(first, "Rndrng_Prvdr_City"), state: s(first, "Rndrng_Prvdr_State_Abrvtn"),
    participating: s(first, "Rndrng_Prvdr_Mdcr_Prtcptg_Ind") !== "N", truncated: raw.length >= PAGE,
    rows: raw.map((r) => ({
      code: s(r, "HCPCS_Cd").toUpperCase(), description: s(r, "HCPCS_Desc"), drug: s(r, "HCPCS_Drug_Ind") === "Y",
      facility: s(r, "Place_Of_Srvc") === "F", patients: num(r, "Tot_Benes"), services: num(r, "Tot_Srvcs"),
      avgCharge: num(r, "Avg_Sbmtd_Chrg"), avgAllowed: num(r, "Avg_Mdcr_Alowd_Amt"), avgPaid: num(r, "Avg_Mdcr_Pymt_Amt"),
    })).sort((a, b) => b.services * b.avgAllowed - a.services * a.avgAllowed),
  };
}

export async function getUtilization(uuid: string, npi: string): Promise<Utilization | null> {
  const q = new URLSearchParams({ "filter[Rndrng_NPI]": npi, size: String(PAGE) });
  const res = await fetch(`https://data.cms.gov/data-api/v1/dataset/${uuid}/data?${q}`, {
    next: { revalidate: 86_400 }, signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`data.cms.gov answered ${res.status}`);
  const raw: unknown = await res.json();
  if (!Array.isArray(raw)) throw new Error("data.cms.gov returned an unexpected answer");
  // If CMS ever ignored the filter, we would show someone else's billing under this name.
  if (raw.some((r) => String(r.Rndrng_NPI) !== npi)) throw new Error("data.cms.gov returned rows for a different NPI");
  return toUtilization(raw);
}
