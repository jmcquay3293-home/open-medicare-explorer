import { applyWorkFloor, calculatePayment, type PaymentResult } from "./payment";
import { explainStatus, isPayable } from "./rules";

/** The stored columns pricing needs. Decimals stay strings so nothing is rounded early. */
export interface PriceableRvu {
  status_code: string; work_rvu: string; non_fac_pe_rvu: string; fac_pe_rvu: string; mp_rvu: string;
  conversion_factor: string; qp_conversion_factor: string | null;
  opps_non_fac_pe_rvu: string | null; opps_fac_pe_rvu: string | null; opps_mp_rvu: string | null;
  qp_opps_non_fac_pe_rvu: string | null; qp_opps_fac_pe_rvu: string | null; qp_opps_mp_rvu: string | null;
}
export interface PriceOptions {
  facility: boolean; qp: boolean; percent?: 100 | 150 | 200; workFloor: string | null;
  /** Null prices the code nationally, with every index at 1. */
  place: { work_gpci: string; pe_gpci: string; mp_gpci: string } | null;
}
export interface Price {
  peRvu: string; cf: string; workGpci: string;
  payment: PaymentResult | null; notPriced: string | null;
}

/** Everything that decides a price, in one place, so the page and the CMS check cannot differ. */
export function priceCode(rvu: PriceableRvu, o: PriceOptions): Price {
  const useQp = o.qp && rvu.qp_conversion_factor !== null;
  const peRvu = o.facility ? rvu.fac_pe_rvu : rvu.non_fac_pe_rvu;
  const cf = useQp ? rvu.qp_conversion_factor! : rvu.conversion_factor;
  const workGpci = o.place ? applyWorkFloor(o.place.work_gpci, o.workFloor) : "1.000";
  const base = { peRvu, cf, workGpci };

  if (!isPayable(rvu.status_code)) return { ...base, payment: null, notPriced: explainStatus(rvu.status_code) };
  // About 1,000 payable codes have no RVUs at all. That means no national price, not a price of $0.
  if (+rvu.work_rvu + +peRvu + +rvu.mp_rvu === 0) return { ...base, payment: null, notPriced: explainStatus("C") };

  const [oppsPeRvu, oppsMpRvu] = useQp
    ? [o.facility ? rvu.qp_opps_fac_pe_rvu : rvu.qp_opps_non_fac_pe_rvu, rvu.qp_opps_mp_rvu]
    : [o.facility ? rvu.opps_fac_pe_rvu : rvu.opps_non_fac_pe_rvu, rvu.opps_mp_rvu];
  const payment = calculatePayment({
    workRvu: rvu.work_rvu, peRvu, mpRvu: rvu.mp_rvu, workGpci,
    peGpci: o.place?.pe_gpci ?? "1.000", mpGpci: o.place?.mp_gpci ?? "1.000",
    conversionFactor: cf, oppsPeRvu, oppsMpRvu, percent: o.percent,
  });
  return { ...base, payment, notPriced: null };
}
