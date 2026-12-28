import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { aggregatePsps, parseGpci, parseOppsCap, parseRvu, parseZip5 } from "../lib/cms/parse";
import { capCsv, gpciCsv, pspsCsv, rvuCsv, zip5Txt } from "./fixtures";

describe("CMS file parsers", () => {
  it("reads stacked RVU headers", () => {
    const { rows } = parseRvu(rvuCsv());
    expect(rows[0]).toMatchObject({ hcpcs: "99213", work: "1.30", nonFacPe: "1.46", facPe: "0.55", mp: "0.09", cf: "33.4009", qpCf: null, qpOpps: null });
    expect(rows.find((r) => r.hcpcs === "99221")).toMatchObject({ nonFacNa: true, facNa: false });
  });
  it("reads the combined 2027 layout without mixing up the two factors", () => {
    expect(parseRvu(rvuCsv({ combined: true, cf: "33.4002" })).rows[1]).toMatchObject({
      cf: "33.4002", qpCf: "33.5691", opps: { nonFacPe: "4.00", facPe: "4.10", mp: "0.10" }, qpOpps: { nonFacPe: "3.90", facPe: "4.00", mp: "0.09" },
    });
  });
  it("tells the 2026 cap columns apart by position, because their titles match", () => {
    expect(parseRvu(rvuCsv()).rows[1].opps).toEqual({ nonFacPe: "4.00", facPe: "4.10", mp: "0.10" });
  });
  it("refuses a file whose parts do not add up to CMS's totals", () => {
    expect(() => parseRvu(rvuCsv({ breakTotals: true }))).toThrow(/do not add up/);
  });
  it("keeps the unfloored work GPCI and restores leading zeros", () => {
    expect(parseGpci(gpciCsv()).rows[0]).toMatchObject({ work: "0.980", name: "REST OF STATE" });
    expect(parseGpci(gpciCsv(false)).rows[2]).toMatchObject({ carrier: "01112", locality: "05", work: "1.090" });
  });
  it("reads CMS's finished prices", () => {
    expect(parseOppsCap(capCsv)[0]).toEqual({ hcpcs: "70553", modifier: "", carrier: "13202", locality: "01", facility: "1.00", nonFacility: "2.00" });
  });
  it("reads ZIP rows by position", () => {
    const rows = parseZip5(zip5Txt);
    expect(rows[0]).toEqual({ state: "NY", zip: "14609", carrier: "13282", locality: "99", needsPlus4: false });
    expect(rows[1].needsPlus4).toBe(true);
  });
  it("adds up PSPS without treating hidden counts as zero", async () => {
    const { groups, sourceRows } = await aggregatePsps(Readable.from([pspsCsv]));
    expect(sourceRows).toBe(5);
    expect(groups.find((g) => g.hcpcs === "99213" && g.modifier === "")).toEqual({
      hcpcs: "99213", modifier: "", specialty: "11", submitted: 1004, denied: 50, deniedHiddenMax: 4, hiddenRows: 1, paid: 60500.75,
    });
    expect(groups.find((g) => g.modifier === "25")).toMatchObject({ submitted: 500, denied: 0, deniedHiddenMax: 10 });
  });
});
