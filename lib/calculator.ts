import "server-only";
import type { PaymentResult } from "./pfs/payment";
import { priceCode } from "./pfs/price";
import { bilateralRule, denialRate } from "./pfs/rules";
import { getLocalities, getReleases, getRvus, getVolume, getZip, type Locality, type Release, type Rvu, type Volume } from "./queries";

export interface CalculatorForm {
  code: string; modifier: string; pos: "office" | "facility"; zip: string; locality: string; quarter: string; qp: boolean;
}

export function readForm(p: Record<string, string | string[] | undefined>): CalculatorForm {
  const s = (k: string) => { const v = p[k]; return (Array.isArray(v) ? v[0] : v ?? "").trim(); };
  return {
    code: s("code").toUpperCase().slice(0, 10), modifier: s("mod").toUpperCase().slice(0, 5),
    pos: s("pos") === "facility" ? "facility" : "office",
    zip: s("zip").slice(0, 10), locality: s("loc").slice(0, 20), quarter: s("q").slice(0, 10), qp: s("qp") === "1",
  };
}

export interface CalculatorResult {
  release: Release; rvu: Rvu; peRvu: string; place: Locality | null; workGpci: string;
  cf: string; notes: string[]; notPriced: string | null;
  payment: PaymentResult | null; percent: 100 | 150 | 200; volume: Volume | null; rate: { low: number; high: number } | null;
}
export interface CalculatorPage {
  releases: Release[]; release: Release | null; localities: Locality[];
  /** Set when today is past the last period we have rates for. */
  outdated: boolean;
  error: string | null; result: CalculatorResult | null;
}

const todayInMedicareTime = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

export async function loadCalculator(form: CalculatorForm): Promise<CalculatorPage> {
  const releases = await getReleases();
  const today = todayInMedicareTime();
  const release =
    releases.find((r) => r.effective_quarter === form.quarter) ??
    releases.find((r) => r.effective_from <= today && today <= r.effective_to) ??
    releases.at(-1) ?? null;
  const localities = release ? await getLocalities(release.source_version) : [];
  const outdated = releases.length > 0 && today > releases.at(-1)!.effective_to;
  const page: CalculatorPage = { releases, release, localities, outdated, error: null, result: null };
  const fail = (error: string): CalculatorPage => ({ ...page, error });

  if (!form.code || !release) return page;
  if (!/^[0-9A-Z]{5}$/.test(form.code)) return fail("Enter a 5-character CPT or HCPCS code, such as 99213 or G0439.");
  if (form.modifier && !/^[0-9A-Z]{2}$/.test(form.modifier)) return fail("A modifier is 2 characters, such as 26, TC or 50.");

  const notes: string[] = [];
  let place: Locality | null = null;
  if (form.zip) {
    const zip = form.zip.slice(0, 5);
    if (!/^\d{5}(-?\d{4})?$/.test(form.zip)) return fail("Enter a 5-digit ZIP code, or clear it and choose a locality.");
    const hits = await getZip(zip);
    const matches = localities.filter((l) => hits.some((h) => h.carrier === l.carrier && h.locality === l.locality));
    if (matches.length === 0) return fail(`Medicare's ZIP file does not match ${zip} to a payment locality. Clear the ZIP and choose a locality.`);
    if (matches.length > 1) return fail(`ZIP ${zip} covers more than one payment locality: ${matches.map((m) => `${m.locality_name}, ${m.state}`).join("; ")}. Clear the ZIP and choose one.`);
    place = matches[0];
    if (hits.some((h) => h.needs_plus4))
      notes.push(`Part of ZIP ${zip} may be in a different payment area. CMS uses the full ZIP+4 there, so check that the area named above is right.`);
  } else if (form.locality) {
    place = localities.find((l) => `${l.carrier}-${l.locality}` === form.locality) ?? null;
    if (!place) return fail("That locality does not exist in the period you chose. Pick one from the list.");
  }

  const rows = await getRvus(release.source_version, form.code);
  if (rows.length === 0) return fail(`${form.code} is not on the Medicare physician fee schedule for this period.`);
  const exact = rows.find((r) => r.modifier === form.modifier);
  const base = rows.find((r) => r.modifier === "");
  if (!exact && ["26", "TC"].includes(form.modifier))
    return fail(`${form.code} has no separate ${form.modifier} price. Medicare does not split this code into professional and technical parts.`);
  const rvu = exact ?? base;
  if (!rvu) return fail(`${form.code} is only priced with a modifier: ${rows.map((r) => r.modifier).join(", ")}.`);

  if (form.zip && form.locality && `${place!.carrier}-${place!.locality}` !== form.locality)
    notes.push("This uses the ZIP code. The locality you chose was ignored, because it does not match.");
  let percent: 100 | 150 | 200 = 100;
  if (!exact && form.modifier === "50") {
    const rule = bilateralRule(rvu.bilat_ind);
    percent = rule.percent;
    notes.push(rule.note);
  } else if (!exact && form.modifier) {
    notes.push(`Modifier ${form.modifier} is not priced here. Some modifiers do change payment, so treat this as the amount without it.`);
  }

  const facility = form.pos === "facility";
  if (facility ? rvu.fac_na : rvu.non_fac_na)
    notes.push(`CMS marks this code as rarely or never performed in ${facility ? "a facility" : "an office"}, so this price may not apply.`);
  if (form.qp && !rvu.qp_conversion_factor) notes.push("CMS lists no separate rate for qualifying APM participants for this code.");

  const { peRvu, cf, workGpci, payment, notPriced } = priceCode(rvu, {
    facility, qp: form.qp, percent, place, workFloor: release.work_gpci_floor,
  });
  if (payment?.capApplied)
    notes.push(`The formula gives $${payment.formulaAmount}, but by law Medicare pays no more for this imaging service than the hospital outpatient rate, $${payment.capAmount}.`);

  const volume = await getVolume(form.code, form.modifier);
  return {
    ...page,
    result: {
      release, rvu, peRvu, place, workGpci, cf, notes, notPriced, payment, volume, percent,
      rate: volume && denialRate({ submitted: volume.submitted, denied: volume.denied, deniedHiddenMax: volume.denied_hidden_max, hiddenVolumeRows: volume.hidden_rows }),
    },
  };
}
