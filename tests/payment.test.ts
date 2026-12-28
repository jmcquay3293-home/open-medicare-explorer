import { describe, expect, it } from "vitest";
import { applyWorkFloor, calculatePayment, toFixedPoint } from "../lib/pfs/payment";
import { priceCode, type PriceableRvu } from "../lib/pfs/price";
import { bilateralRule, denialRate, isPayable } from "../lib/pfs/rules";

const base = { workRvu: "1.30", peRvu: "1.46", mpRvu: "0.09", workGpci: "1.000", peGpci: "1.000", mpGpci: "1.000", conversionFactor: "33.4009" };

describe("calculatePayment", () => {
  it("prices 2.85 total RVUs at the 2026 rate as $95.19", () => {
    const r = calculatePayment(base);
    expect(r.allowed).toBe("95.19"); // 2.85 x 33.4009 = 95.192565
    expect(r.medicareShare).toBe("76.15");
    expect(r.patientShare).toBe("19.04");
  });
  it("applies each GPCI to its own RVU", () => {
    // 1.3*1.064 + 1.46*1.162 + 0.09*1.586 = 3.22246; x 33.4009 = 107.633064...
    const r = calculatePayment({ ...base, workGpci: "1.064", peGpci: "1.162", mpGpci: "1.586" });
    expect(r).toMatchObject({ workAdjusted: "1.3832", peAdjusted: "1.6965", mpAdjusted: "0.1427", totalAdjusted: "3.2225", allowed: "107.63" });
  });
  it("rounds half a cent up, where floating point would not", () => {
    expect(calculatePayment({ ...base, workRvu: "1.005", peRvu: "0", mpRvu: "0", conversionFactor: "1" }).allowed).toBe("1.01");
  });
  it("uses the lower of the formula and the imaging cap", () => {
    const capped = calculatePayment({ ...base, oppsPeRvu: "0.50", oppsMpRvu: "0.02" });
    expect(capped).toMatchObject({ capApplied: true, allowed: "60.79", capAmount: "60.79", formulaAmount: "95.19" });
    expect(calculatePayment({ ...base, oppsPeRvu: "9.00", oppsMpRvu: "0.09" }).capApplied).toBe(false);
    expect(calculatePayment({ ...base, oppsPeRvu: "0.00", oppsMpRvu: "0.00" }).capAmount).toBeNull();
  });
  it("pays 150% for bilateral services", () => {
    expect(calculatePayment({ ...base, percent: 150 }).allowed).toBe("142.79"); // 142.7888475
  });
  it("always splits the allowed amount exactly", () => {
    for (let i = 1; i < 500; i++) {
      const r = calculatePayment({ ...base, workRvu: (i / 100).toFixed(2) });
      expect(Math.round(+r.medicareShare * 100) + Math.round(+r.patientShare * 100)).toBe(Math.round(+r.allowed * 100));
    }
  });
  it("rejects anything that is not a plain number", () => {
    expect(() => toFixedPoint("NA")).toThrow();
    expect(() => toFixedPoint("")).toThrow();
  });
});

describe("work GPCI floor", () => {
  it("lifts only work indexes that are under the floor", () => {
    expect(applyWorkFloor("0.982", "1.000")).toBe("1.000");
    expect(applyWorkFloor("1.500", "1.000")).toBe("1.500");
    expect(applyWorkFloor("0.982", null)).toBe("0.982");
  });
});

describe("rules", () => {
  it("prices only A, R and T codes", () => {
    expect(["A", "R", "T", "C", "N", "J", "X"].filter(isPayable)).toEqual(["A", "R", "T"]);
  });
  it("follows the bilateral indicator", () => {
    expect(["0", "1", "2", "3", "9"].map((i) => bilateralRule(i).percent)).toEqual([100, 150, 100, 200, 100]);
  });
  it("gives a range when CMS hides denials, and nothing without volume", () => {
    const range = denialRate({ submitted: 1000, denied: 50, deniedHiddenMax: 20, hiddenVolumeRows: 3 })!;
    expect(range.low).toBeCloseTo(5);
    expect(range.high).toBeCloseTo(7);
    expect(denialRate({ submitted: 0, denied: 0, deniedHiddenMax: 0, hiddenVolumeRows: 3 })).toBeNull();
  });
});

describe("priceCode", () => {
  const rvu: PriceableRvu = {
    status_code: "A", work_rvu: "1.30", non_fac_pe_rvu: "1.46", fac_pe_rvu: "0.33", mp_rvu: "0.09", conversion_factor: "33.4009", qp_conversion_factor: "33.5675",
    opps_non_fac_pe_rvu: "0.00", opps_fac_pe_rvu: "0.00", opps_mp_rvu: "0.00", qp_opps_non_fac_pe_rvu: "0.00", qp_opps_fac_pe_rvu: "0.00", qp_opps_mp_rvu: "0.00",
  };
  const national = { facility: false, qp: false, workFloor: "1.000", place: null };
  it("uses the right practice expense and conversion factor", () => {
    expect(priceCode(rvu, national).payment?.allowed).toBe("95.19");
    expect(priceCode(rvu, { ...national, facility: true }).payment?.allowed).toBe("57.45"); // 1.72 x 33.4009
    expect(priceCode(rvu, { ...national, qp: true }).payment?.allowed).toBe("95.67"); // 2.85 x 33.5675
  });
  it("never shows a payable code with no RVUs as $0", () => {
    const p = priceCode({ ...rvu, status_code: "R", work_rvu: "0.00", non_fac_pe_rvu: "0.00", mp_rvu: "0.00" }, national);
    expect(p.payment).toBeNull();
    expect(p.notPriced).toMatch(/regional Medicare contractor/);
  });
});
