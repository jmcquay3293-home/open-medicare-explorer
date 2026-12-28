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
export interface Range { low: number; high: number }
export type Verdict =
  | { kind: "match" | "professional" | "technical"; expected: Range }
  | { kind: "below" | "above"; expected: Range; percent: number }
  | { kind: "none"; reason: string };

/**
 * Compares a provider's average allowed amount with the fee schedule for the
 * same year, place and setting. The rate can change during a year, so the
 * expected amount is a range.
 */
export function reconcile(o: {
  allowed: number; facility: boolean; drug: boolean; share: number; place: Place | null; workFloor: string | null; earlyCf: string | null;
  /** This code's fee schedule rows, by modifier. */
  rvus: Map<string, PriceableRvu>;
}): Verdict {
  if (o.drug) return { kind: "none", reason: "Drug, priced separately" };
  const full = o.rvus.get("");
  if (!full) return { kind: "none", reason: "Not on the fee schedule" };
  if (!o.place) return { kind: "none", reason: "Payment area unknown" };
  const price = (r: PriceableRvu) => priceCode(r, { facility: o.facility, qp: false, workFloor: o.workFloor, place: o.place });
  const range = (r: PriceableRvu): Range | null => {
    const high = price(r).payment, low = o.earlyCf ? price({ ...r, conversion_factor: o.earlyCf }).payment : high;
    return high && low && { low: (+low.allowed * o.share) / 100, high: (+high.allowed * o.share) / 100 };
  };
  const expected = range(full);
  if (!expected) return { kind: "none", reason: full.status_code === "X" ? "Paid under another schedule" : full.status_code === "J" ? "Anesthesia, priced by time" : "No national price" };
  const fits = (r: Range) => o.allowed >= r.low * (1 - TOLERANCE) && o.allowed <= r.high * (1 + TOLERANCE);
  if (fits(expected)) return { kind: "match", expected };
  for (const [mod, kind] of [["26", "professional"], ["TC", "technical"]] as const) {
    const part = o.rvus.get(mod), r = part && range(part);
    if (r && fits(r)) return { kind, expected: r };
  }
  return o.allowed < expected.low
    ? { kind: "below", expected, percent: (1 - o.allowed / expected.low) * 100 }
    : { kind: "above", expected, percent: (o.allowed / expected.high - 1) * 100 };
}
