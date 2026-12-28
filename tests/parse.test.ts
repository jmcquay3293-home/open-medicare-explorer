import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { aggregatePsps, parseGpci, parseRvu, parseZip5 } from "../lib/cms/parse";
import { gpciCsv, pspsCsv, rvuCsv, zip5Txt } from "./fixtures";

describe("CMS file parsers", () => {
  it("reads stacked RVU headers", () => {
    const { rows } = parseRvu(rvuCsv());
    expect(rows[0]).toMatchObject({ hcpcs: "99213", work: "1.30", nonFacPe: "1.46", facPe: "0.55", mp: "0.09", cf: "33.4009", qpCf: null, oppsNonFacPe: "0.00" });
    expect(rows.find((r) => r.hcpcs === "99221")).toMatchObject({ nonFacNa: true, facNa: false });
  });
  it("reads the combined 2027 layout without mixing up the two factors", () => {
    expect(parseRvu(rvuCsv({ combined: true, cf: "32.6286" })).rows[0]).toMatchObject({ cf: "32.6286", qpCf: "32.9548" });
  });
  it("refuses a file whose parts do not add up to CMS's totals", () => {
    expect(() => parseRvu(rvuCsv({ breakTotals: true }))).toThrow(/do not add up/);
  });
  it("keeps the unfloored work GPCI and restores leading zeros", () => {
    expect(parseGpci(gpciCsv()).rows[0]).toMatchObject({ work: "0.980", name: "REST OF STATE" });
    expect(parseGpci(gpciCsv(false)).rows[2]).toMatchObject({ carrier: "01112", locality: "05", work: "1.090" });
  });
  it("reads ZIP rows by position", () => {
    expect(parseZip5(zip5Txt)[0]).toEqual({ state: "NY", zip: "14609", carrier: "13282", locality: "99" });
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
