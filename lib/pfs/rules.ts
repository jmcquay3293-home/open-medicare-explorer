/** CMS status codes. Only A, R and T are priced with RVUs. */
const STATUS: Record<string, string> = {
  B: "Medicare bundles this into other services and does not pay for it separately.",
  C: "Your regional Medicare contractor sets this price, so there is no national formula amount.",
  E: "Regulation excludes this code from the physician fee schedule.",
  I: "Medicare does not accept this code. Another code is used instead.",
  J: "This is an anesthesia service, priced by base and time units instead of RVUs.",
  M: "This is a reporting-only code with no payment.",
  N: "Medicare does not cover this service.",
  P: "This is bundled or excluded, with no separate payment.",
  Q: "This is a therapy reporting code with no payment.",
  X: "By law this is not a physician service. It may be paid under a different fee schedule, such as the one for lab tests or drugs.",
};

export const isPayable = (status: string) => ["A", "R", "T"].includes(status);

export function explainStatus(status: string): string {
  return STATUS[status] ?? `CMS lists this code with status ${status}, which the physician fee schedule does not price.`;
}

/** What modifier 50 (both sides) does, from the CMS bilateral indicator. */
export function bilateralRule(ind: string): { percent: 100 | 150 | 200; note: string } {
  if (ind === "1") return { percent: 150, note: "Modifier 50: both sides are paid at 150% of the one-side amount." };
  if (ind === "3") return { percent: 200, note: "Modifier 50: each side is paid in full, so 200% of the one-side amount." };
  if (ind === "2") return { percent: 100, note: "Modifier 50: this price already covers both sides, so there is no increase." };
  return { percent: 100, note: "Modifier 50: Medicare gives no bilateral increase for this code." };
}

export interface DenialTotals {
  submitted: number;
  denied: number;
  deniedHiddenMax: number;
  hiddenVolumeRows: number;
}

/**
 * CMS hides counts of 10 or fewer, so the true rate is a range:
 * low = hidden denials are all 0, high = all as large as they could be.
 */
export function denialRate(t: DenialTotals): { low: number; high: number } | null {
  if (t.submitted <= 0) return null;
  const pct = (n: number) => Math.min(100, (n / t.submitted) * 100);
  return { low: pct(t.denied), high: pct(t.denied + t.deniedHiddenMax) };
}
