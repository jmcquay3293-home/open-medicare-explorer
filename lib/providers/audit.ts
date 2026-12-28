import "server-only";
import { PROVIDER_SOURCE } from "../cms/sources";
import { denialRate } from "../pfs/rules";
import { getCompareRelease, getLiveDataset, getRvusForCodes, getVolumeForCodes, getZipLocalities, type Locality, type Rvu } from "../queries";
import { getProvider, type Provider } from "./nppes";
import { paymentShare, reconcile, type Verdict } from "./reconcile";
import { getUtilization, type ServiceRow, type Utilization } from "./utilization";

/** Each source can fail alone, and the page still shows the others. */
export type Loaded<T> = { ok: true; value: T } | { ok: false };
async function attempt<T>(what: string, run: () => Promise<T>): Promise<Loaded<T>> {
  try { return { ok: true, value: await run() }; } catch (e) { console.error(`${what} failed`, e); return { ok: false }; }
}

export interface AuditRow extends ServiceRow { name: string; verdict: Verdict; denial: { low: number; high: number } | null }
export interface Billing { year: string; use: Utilization; rows: AuditRow[]; place: Locality | null; share: number; denialYear: number | null }

async function loadBilling(npi: string, profile: Promise<Loaded<Provider | null>>): Promise<Billing | null> {
  const dataset = await getLiveDataset(PROVIDER_SOURCE.dataset);
  if (!dataset) throw new Error("no provider dataset in sync_metadata");
  const [use, release] = await Promise.all([getUtilization(dataset.uuid, npi), getCompareRelease(+dataset.version)]);
  if (!use) return null;
  const known = await profile;
  const otherZips = known.ok && known.value ? known.value.locations.map((l) => l.zip) : [];
  const codes = [...new Set(use.rows.map((r) => r.code))];
  const [rvus, volumes, areas] = await Promise.all([
    release ? getRvusForCodes(release.source_version, codes) : [], getVolumeForCodes(codes),
    release ? getZipLocalities(release.source_version, [use.zip, ...otherZips]) : new Map<string, Locality>(),
  ]);
  const id = (l: Locality) => `${l.carrier}|${l.locality}`;
  const place = areas.get(use.zip) ?? null;
  const others = [...new Map([...areas.values()].map((l) => [id(l), l])).values()]
    .filter((l) => !place || id(l) !== id(place)).map((l) => ({ name: `${l.locality_name}, ${l.state}`, place: l }));
  const byCode = new Map<string, Map<string, Rvu>>();
  for (const r of rvus) byCode.set(r.hcpcs_code, (byCode.get(r.hcpcs_code) ?? new Map<string, Rvu>()).set(r.modifier, r));
  const volume = new Map(volumes.map((v) => [v.hcpcs_code, v]));
  const share = paymentShare(use.specialty);
  return {
    year: dataset.version, use, place, share, denialYear: volumes[0]?.data_year ?? null,
    rows: use.rows.map((row) => {
      const parts = byCode.get(row.code) ?? new Map<string, Rvu>(), v = volume.get(row.code);
      return {
        ...row,
        // CMS's own text for letter codes only. For CPT codes, the Medicare short descriptor.
        name: parts.values().next().value?.short_desc ?? (/^[A-Z]/.test(row.code) ? row.description : ""),
        verdict: release
          ? reconcile({ allowed: row.avgAllowed, facility: row.facility, drug: row.drug, share: use.participating ? share : share * 0.95, home: place, others, workFloor: release.work_gpci_floor, earlyCf: release.early_cf, rvus: parts })
          : { kind: "none", reason: "Fee schedule not loaded" },
        denial: v ? denialRate({ submitted: v.submitted, denied: v.denied, deniedHiddenMax: v.denied_hidden_max, hiddenVolumeRows: 0 }) : null,
      };
    }),
  };
}

export async function loadAudit(npi: string): Promise<{ profile: Loaded<Provider | null>; billing: Loaded<Billing | null> }> {
  const profile = attempt("NPPES", () => getProvider(npi));
  const billing = attempt("provider billing", () => loadBilling(npi, profile));
  return { profile: await profile, billing: await billing };
}
