/**
 * Medicare Physician Fee Schedule payment math.
 *
 *   Allowed = (Work RVU x Work GPCI + PE RVU x PE GPCI + MP RVU x MP GPCI) x CF
 *
 * Every step uses whole-number (BigInt) arithmetic on the exact decimals CMS
 * publishes, and rounds once, to the cent, at the end. Nothing here is
 * estimated, and no AI model is involved.
 */
const SCALE = 6;
const ONE = 10n ** BigInt(SCALE);

/** "33.4009" -> 33400900n. Rejects anything that is not a plain decimal. */
export function toFixedPoint(value: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d*))?$/.exec(value.trim());
  if (!m) throw new Error(`Not a decimal number: "${value}"`);
  const frac = m[3] ?? "";
  if (/[1-9]/.test(frac.slice(SCALE))) throw new Error(`Too many decimals: "${value}"`);
  const n = BigInt(m[2]) * ONE + BigInt(frac.slice(0, SCALE).padEnd(SCALE, "0"));
  return m[1] ? -n : n;
}

function roundDiv(n: bigint, d: bigint): bigint {
  return n < 0n ? -((-n * 2n + d) / (d * 2n)) : (n * 2n + d) / (d * 2n);
}

/** Fixed-point value (with `scale` decimals) to a string with `places` decimals. */
function format(n: bigint, scale: number, places: number): string {
  const r = roundDiv(n, 10n ** BigInt(scale - places));
  const neg = r < 0n;
  const s = (neg ? -r : r).toString().padStart(places + 1, "0");
  return `${neg ? "-" : ""}${s.slice(0, s.length - places)}.${s.slice(-places)}`;
}

/** Applies a by-law increase to a published conversion factor, to 4 decimals. */
export function adjustConversionFactor(cf: string, multiplier: string): string {
  return format(toFixedPoint(cf) * toFixedPoint(multiplier), SCALE * 2, 4);
}

/** The higher of the published work GPCI and the statutory floor, if any. */
export function applyWorkFloor(gpci: string, floor: string | null): string {
  return floor !== null && toFixedPoint(floor) > toFixedPoint(gpci) ? floor : gpci;
}

export interface PaymentInput {
  workRvu: string;
  /** Facility or non-facility PE RVU, already chosen by place of service. */
  peRvu: string;
  mpRvu: string;
  workGpci: string;
  peGpci: string;
  mpGpci: string;
  conversionFactor: string;
  /** Imaging cap: PE and MP RVUs that reproduce the hospital outpatient price. */
  oppsPeRvu?: string | null;
  oppsMpRvu?: string | null;
  /** 100 normally; 150 or 200 for some bilateral (modifier 50) services. */
  percent?: 100 | 150 | 200;
}

export interface PaymentResult {
  workAdjusted: string;
  peAdjusted: string;
  mpAdjusted: string;
  totalAdjusted: string;
  /** RVU formula amount, before the imaging cap and bilateral adjustment. */
  formulaAmount: string;
  /** Imaging cap amount, or null when the cap does not apply to this code. */
  capAmount: string | null;
  capApplied: boolean;
  allowed: string;
  /** 80% of allowed: Medicare's share once the Part B deductible is met. */
  medicareShare: string;
  patientShare: string;
}

export function calculatePayment(i: PaymentInput): PaymentResult {
  const cf = toFixedPoint(i.conversionFactor);
  const work = toFixedPoint(i.workRvu) * toFixedPoint(i.workGpci);
  const pe = toFixedPoint(i.peRvu) * toFixedPoint(i.peGpci);
  const mp = toFixedPoint(i.mpRvu) * toFixedPoint(i.mpGpci);
  const total = work + pe + mp; // 12 decimals
  const formula = total * cf; // 18 decimals

  let cap: bigint | null = null;
  if (i.oppsPeRvu != null && i.oppsMpRvu != null && toFixedPoint(i.oppsPeRvu) > 0n) {
    cap =
      (work +
        toFixedPoint(i.oppsPeRvu) * toFixedPoint(i.peGpci) +
        toFixedPoint(i.oppsMpRvu) * toFixedPoint(i.mpGpci)) *
      cf;
  }
  const capApplied = cap !== null && cap < formula;
  const base = capApplied ? cap! : formula;

  const cents = roundDiv(base * BigInt(i.percent ?? 100), 100n * 10n ** 16n);
  const share = roundDiv(cents * 80n, 100n);

  return {
    workAdjusted: format(work, 12, 4),
    peAdjusted: format(pe, 12, 4),
    mpAdjusted: format(mp, 12, 4),
    totalAdjusted: format(total, 12, 4),
    formulaAmount: format(formula, 18, 2),
    capAmount: cap === null ? null : format(cap, 18, 2),
    capApplied,
    allowed: format(cents, 2, 2),
    medicareShare: format(share, 2, 2),
    patientShare: format(cents - share, 2, 2),
  };
}
