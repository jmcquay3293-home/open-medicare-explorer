import { priceCode, type PriceableRvu } from "../pfs/price";

/** Medicare pays these professions a set share of the physician fee schedule. */
const SHARE: Record<string, number> = {
  "Nurse Practitioner": 85, "Physician Assistant": 85, "Certified Clinical Nurse Specialist": 85,
  "Registered Dietitian or Nutrition Professional": 85, "Licensed Clinical Social Worker": 75,
  "Mental Health Counselor": 75, "Marriage and Family Therapist": 75,
};
export const paymentShare = (specialty: string) => SHARE[specialty] ?? 100;

/** Averages come in odd fractions of a cent and mix a few claims, so 1% either way still counts as a match. */
const TOLERANCE = 0.01;

export interface Place { work_gpci: string; pe_gpci: string; mp_gpci: string }
export interface Area { name: string; place: Place }
export interface Range { low: number; high: number }
/** The whole service, or for scans and some tests, only the reading (26) or only the equipment and staff (TC). */
export type Part = "full" | "professional" | "technical";
export type ComparableRvu = PriceableRvu & { mult_ind: string };
export type Verdict =
  | { kind: "match"; part: Part; expected: Range }
  /** Fits the rate in one or more other places the provider works. The data cannot say which. */
  | { kind: "elsewhere"; part: Part; expected: Range; areas: string[] }
  /** Between the rates of the places the provider works, as a mix would be. */
  | { kind: "between"; part: Part; expected: Range }
  /** `reduced`: Medicare's same-day reduction rule for this code is large enough to explain it. */
  | { kind: "below"; part: Part; expected: Range; percent: number; reduced: boolean }
  | { kind: "above"; part: Part; expected: Range; percent: number }
  | { kind: "none"; reason: string };

interface Candidate extends Range { part: Part; floor: number }

/**
 * The lowest average Medicare's same-day reduction rules allow, as shares of
 * the professional part, technical part, or practice expense.
 */
const SAME_DAY: Record<string, { pe?: number; professional?: number; technical?: number; all?: number }> = {
  "2": { all: 0.5 }, // surgery: later procedures at 50%
  "4": { professional: 0.95, technical: 0.5 }, // imaging
  "5": { pe: 0.5 }, // therapy: practice expense halved after the first unit
  "6": { technical: 0.75 }, // cardiovascular tests
  "7": { technical: 0.8 }, // eye tests
};

/**
 * Compares a provider's average allowed amount with the fee schedule for the
 * same year, place and setting. The rate can change during a year, so the
 * expected amount is a range.
 */
export function reconcile(o: {
  allowed: number; facility: boolean; drug: boolean; share: number; workFloor: string | null; earlyCf: string | null;
  /** Where the billing data places the provider, then anywhere else the registry lists. */
  home: Place | null; others: Area[];
  /** This code's fee schedule rows, by modifier. */
  rvus: Map<string, ComparableRvu>;
}): Verdict {
  if (o.drug) return { kind: "none", reason: "Drug, priced separately" };
  const full = o.rvus.get("");
  if (!full) return { kind: "none", reason: "Not on the fee schedule" };
  if (!o.home) return { kind: "none", reason: "Payment area unknown" };

  const amount = (r: PriceableRvu, place: Place) => {
    const p = priceCode(r, { facility: o.facility, qp: false, workFloor: o.workFloor, place }).payment;
    return p && (+p.allowed * o.share) / 100;
  };
  const low = (r: PriceableRvu, place: Place) => amount(o.earlyCf ? { ...r, conversion_factor: o.earlyCf } : r, place);
  const candidatesAt = (place: Place): Candidate[] => {
    const pro = o.rvus.get("26"), tech = o.rvus.get("TC"), rule = SAME_DAY[full.mult_ind] ?? {};
    const floorOf = (r: ComparableRvu, part: Part, least: number): number => {
      if (rule.all) return least * rule.all;
      if (rule.pe) return low({ ...r, non_fac_pe_rvu: String(+r.non_fac_pe_rvu * rule.pe), fac_pe_rvu: String(+r.fac_pe_rvu * rule.pe) }, place) ?? least;
      if (part === "professional") return least * (rule.professional ?? 1);
      if (part === "technical") return least * (rule.technical ?? 1);
      const p = pro && low(pro, place), t = tech && low(tech, place);
      return p && t ? Math.min(least, p * (rule.professional ?? 1) + t * (rule.technical ?? 1)) : least;
    };
    const make = (r: ComparableRvu | undefined, part: Part): Candidate[] => {
      const high = r && amount(r, place), least = r && low(r, place);
      return r && high && least ? [{ part, low: least, high, floor: floorOf(r, part, least) }] : [];
    };
    // In a facility, Medicare pays the hospital for equipment and staff, so the clinician can only bill the reading.
    if (o.facility && pro) return make(pro, "professional");
    return [...make(full, "full"), ...make(pro, "professional"), ...make(tech, "technical")];
  };

  const home = candidatesAt(o.home);
  if (home.length === 0)
    return { kind: "none", reason: full.status_code === "X" ? "Paid under another schedule" : full.status_code === "J" ? "Anesthesia, priced by time" : "No national price" };
  const range = ({ low, high }: Candidate): Range => ({ low, high });
  const fits = (r: Range) => o.allowed >= r.low * (1 - TOLERANCE) && o.allowed <= r.high * (1 + TOLERANCE);

  const same = home.find(fits);
  if (same) return { kind: "match", part: same.part, expected: range(same) };
  const away = o.others.map((a) => ({ area: a.name, candidates: candidatesAt(a.place) }));
  const hits = away.flatMap(({ area, candidates }) => { const c = candidates.find(fits); return c ? [{ area, c }] : []; });
  if (hits.length > 0) {
    const alike = hits.filter((h) => h.c.part === hits[0].c.part);
    return {
      kind: "elsewhere", part: hits[0].c.part, areas: alike.map((h) => h.area),
      expected: { low: Math.min(...alike.map((h) => h.c.low)), high: Math.max(...alike.map((h) => h.c.high)) },
    };
  }
  for (const c of home) {
    const all = [c, ...away.flatMap((a) => a.candidates.filter((x) => x.part === c.part))];
    const span = { low: Math.min(...all.map((x) => x.low)), high: Math.max(...all.map((x) => x.high)) };
    if (all.length > 1 && fits(span)) return { kind: "between", part: c.part, expected: span };
  }

  const reducible = home.find((c) => o.allowed < c.low && o.allowed >= c.floor * (1 - TOLERANCE));
  const distance = (c: Candidate) => (o.allowed < c.low ? 1 - o.allowed / c.low : o.allowed / c.high - 1);
  const near = reducible ?? home.reduce((a, c) => (distance(c) < distance(a) ? c : a));
  const percent = distance(near) * 100;
  return o.allowed < near.low
    ? { kind: "below", part: near.part, expected: range(near), percent, reduced: !!reducible }
    : { kind: "above", part: near.part, expected: range(near), percent };
}
