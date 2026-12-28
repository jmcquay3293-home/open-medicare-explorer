import { describe, expect, it, vi } from "vitest";
import type { PriceableRvu } from "../lib/pfs/price";
import { isValidNpi, splitName } from "../lib/providers/npi";
import { paymentShare, reconcile } from "../lib/providers/reconcile";

vi.mock("server-only", () => ({}));
const { toProvider } = await import("../lib/providers/nppes");
const { toUtilization } = await import("../lib/providers/utilization");

describe("NPI numbers", () => {
  it("accepts real check digits and rejects typos", () => {
    expect(isValidNpi("1003000126")).toBe(true);
    expect(isValidNpi("1234567893")).toBe(true); // CMS's own worked example
    for (const bad of ["1003000127", "1234567890", "3003000126", "100300012", "10030001266", "abcdefghij"]) expect(isValidNpi(bad)).toBe(false);
  });
  it("splits names the ways people type them", () => {
    expect(splitName("Dr. Jane Smith, MD")).toEqual([{ first: "Jane", last: "Smith" }]);
    expect(splitName("Smith, Jane A.")).toEqual([{ first: "Jane", last: "Smith" }]);
    expect(splitName("Smith")).toEqual([{ last: "Smith" }]);
    expect(splitName("Maria De La Cruz")).toEqual([{ first: "Maria", last: "Cruz" }, { first: "Maria", last: "De La Cruz" }]);
    expect(splitName("Sean O'Brien-Lee")).toEqual([{ first: "Sean", last: "O'Brien-Lee" }]);
  });
});

describe("NPPES records", () => {
  it("merges specialties, puts the primary first and never shows a mailing address", () => {
    const p = toProvider({
      number: "1003000126", enumeration_type: "NPI-1", basic: { first_name: "A", last_name: "B", credential: "--", status: "A" },
      addresses: [{ address_purpose: "MAILING", address_1: "HOME ST" }, { address_purpose: "LOCATION", address_1: "1 MAIN", city: "X", state: "MD", postal_code: "208171841" }],
      practiceLocations: [{ address_1: "2 MAIN", address_purpose: "LOCATION" }],
      taxonomies: [{ code: "1", desc: "Internal Medicine", state: "MD" }, { code: "1", desc: "Internal Medicine", state: "VA" }, { code: "2", desc: "Hospitalist", primary: true, state: "DC" }],
    });
    expect(p).toMatchObject({ name: "A B", credential: null, active: true, kind: "individual" });
    expect(p.locations.map((l) => l.line)).toEqual(["1 MAIN", "2 MAIN"]);
    expect(p.locations[0].zip).toBe("20817");
    expect(p.specialties.map((s) => [s.name, s.states])).toEqual([["Hospitalist", ["DC"]], ["Internal Medicine", ["MD", "VA"]]]);
  });
});

describe("Medicare billing rows", () => {
  const row = { Rndrng_NPI: "1003000126", Rndrng_Prvdr_Type: "Internal Medicine", Rndrng_Prvdr_Zip5: "2139", HCPCS_Cd: "99213", HCPCS_Drug_Ind: "N", Place_Of_Srvc: "O", Tot_Benes: "20", Tot_Srvcs: "30", Avg_Sbmtd_Chrg: "200", Avg_Mdcr_Alowd_Amt: "90.5", Avg_Mdcr_Pymt_Amt: "70" };
  it("reads rows and restores a ZIP's leading zero", () => {
    expect(toUtilization([row])).toMatchObject({ zip: "02139", rows: [{ code: "99213", facility: false, avgAllowed: 90.5 }] });
    expect(toUtilization([])).toBeNull();
  });
  it("refuses to turn a blank amount into zero", () => {
    expect(() => toUtilization([{ ...row, Avg_Mdcr_Alowd_Amt: "" }])).toThrow(/Avg_Mdcr_Alowd_Amt/);
  });
});

describe("reconcile", () => {
  const rvu = (work: string, pe: string, mp: string, status = "A"): PriceableRvu => ({
    status_code: status, work_rvu: work, non_fac_pe_rvu: pe, fac_pe_rvu: pe, mp_rvu: mp, conversion_factor: "33.2875", qp_conversion_factor: null,
    opps_non_fac_pe_rvu: "0", opps_fac_pe_rvu: "0", opps_mp_rvu: "0", qp_opps_non_fac_pe_rvu: null, qp_opps_fac_pe_rvu: null, qp_opps_mp_rvu: null,
  });
  const place = { work_gpci: "1.000", pe_gpci: "1.000", mp_gpci: "1.000" };
  const scan = new Map([["", rvu("2", "8", "0")], ["26", rvu("2", "1", "0")], ["TC", rvu("0", "7", "0")]]);
  const run = (allowed: number, more: Partial<Parameters<typeof reconcile>[0]> = {}) =>
    reconcile({ allowed, facility: false, drug: false, share: 100, place, workFloor: "1.000", earlyCf: "32.7442", rvus: scan, ...more });

  it("expects a range, because the 2024 rate changed in March", () => {
    expect(run(330)).toEqual({ kind: "match", expected: { low: 327.44, high: 332.88 } });
  });
  it("recognizes billing for only one part of a scan", () => {
    expect(run(99.5).kind).toBe("professional"); // 3 RVUs: 98.23 to 99.86
    expect(run(231).kind).toBe("technical"); // 7 RVUs: 229.21 to 233.01
  });
  it("measures differences from the nearest end of the range", () => {
    expect(run(300)).toMatchObject({ kind: "below" });
    expect((run(300) as { percent: number }).percent).toBeCloseTo(8.38, 1);
    expect((run(400) as { percent: number }).percent).toBeCloseTo(20.16, 1);
  });
  it("applies the 85% rate for nurse practitioners", () => {
    expect(paymentShare("Nurse Practitioner")).toBe(85);
    expect(run(280.5, { share: 85 }).kind).toBe("match");
  });
  it("explains why there is no comparison instead of guessing", () => {
    expect(run(10, { drug: true })).toEqual({ kind: "none", reason: "Drug, priced separately" });
    expect(run(10, { rvus: new Map() }).kind).toBe("none");
    expect(run(10, { place: null }).kind).toBe("none");
    expect(run(10, { rvus: new Map([["", rvu("0", "0", "0", "X")]]) })).toEqual({ kind: "none", reason: "Paid under another schedule" });
  });
});
