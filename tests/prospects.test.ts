import { describe, expect, it } from "vitest";
import { CHAIN, classify, nameKey } from "../lib/prospects/classify";
import { coveredTo, findFiles } from "../lib/prospects/files";
import { csvCell, readFilters, toQuery } from "../lib/prospects/filters";
import { placeKey, placeReader, registryReader, type Org } from "../lib/prospects/registry";
import { ANY_SPECIALTY, specialtyOf } from "../lib/prospects/specialties";

const org = (npi: string, enumerated: string, x: Partial<Org> = {}): Org => ({
  npi, name: `Practice ${npi} LLC`, dba: "", specialty: "PT", street: `${npi} Main St`, street2: "", city: "Rochester", state: "NY", zip: "14609", phone: "",
  official: "", title: "", officialPhone: "", parent: "", enumerated, updated: "", ...x });
const judge = (...orgs: Org[]) => Object.fromEntries([...classify(orgs, "2025-01-01")].map(([n, v]) => [n, v.kind]));

describe("specialties", () => {
  it("matches the right codes and nothing close to them", () => {
    expect(["225100000X", "261QP2000X", "225X00000X", "213ES0103X", "207XX0005X", "261QU0200X", "207RC0000X"].map(specialtyOf)).toEqual(["PT", "PT", "OT", "POD", "ORTHO", "UC", "CARD"]);
    // Critical care, geriatrics, PT assistant, dentist
    expect(["207RC0200X", "207RG0300X", "225200000X", "122300000X"].map(specialtyOf)).toEqual([null, null, null, null]);
    expect(ANY_SPECIALTY.test('"x","213E00000X","y"')).toBe(true);
    expect(ANY_SPECIALTY.test('"x","122300000X","2251 MAIN ST"')).toBe(true); // a cheap test only; the real check follows
  });
});

describe("addresses and names", () => {
  it("ignores suites, spelling and case", () => {
    expect(placeKey("100 North Main Street, Suite 4", "146091234")).toBe(placeKey("100 N. MAIN ST STE 9", "14609"));
    expect(placeKey("100 Main St", "14609")).not.toBe(placeKey("102 Main St", "14609"));
    expect(placeKey("", "14609")).toBe("");
    expect(nameKey("Smith & Jones Physical Therapy, P.L.L.C.")).toBe(nameKey("SMITH AND JONES PHYSICAL THERAPY PLLC"));
  });
});

describe("lead types", () => {
  it("calls a practice new only when nothing earlier matches", () => {
    expect(judge(org("1", "2015-01-01"), org("2", "2025-06-01"))).toEqual({ 2: "new" });
  });
  it("tells an expansion from paperwork by the address", () => {
    const base = org("1", "2015-01-01", { name: "Alpha PT PC" });
    expect(judge(base, org("2", "2025-06-01", { name: "ALPHA PT, LLC" }))).toEqual({ 2: "expanding" });
    expect(judge(base, org("2", "2025-06-01", { name: "ALPHA PT, LLC", street: "1 Main Street Suite 2" }))).toEqual({ 2: "paperwork" });
    expect(judge(base, org("2", "2025-06-01", { name: "ALPHA PT LLC", state: "TX", zip: "75001" }))).toEqual({ 2: "new" }); // same name, other state
  });
  it("does not link practices that only share a building", () => {
    expect(judge(org("1", "2015-01-01", { street: "5 Medical Plaza Ste 1" }), org("2", "2025-06-01", { street: "5 Medical Plaza Ste 2" }))).toEqual({ 2: "new" });
  });
  it("needs more than a shared name to link two officials", () => {
    const smith = { official: "JOHN SMITH" };
    expect(judge(org("1", "2015-01-01", { ...smith, specialty: "POD" }), org("2", "2025-06-01", smith))).toEqual({ 2: "new" });
    expect(judge(org("1", "2015-01-01", { ...smith, state: "TX", officialPhone: "5855550100" }), org("2", "2025-06-01", { ...smith, officialPhone: "5855550100" }))).toEqual({ 2: "expanding" });
  });
  it("counts only the first of two registrations made together as new", () => {
    expect(judge(org("1", "2025-06-01", { name: "Beta" }), org("2", "2025-06-01", { name: "Beta", street: "1 Main St" }))).toEqual({ 1: "new", 2: "paperwork" });
  });
  it("sets chains and hospitals apart", () => {
    const chain = Array.from({ length: CHAIN + 1 }, (_, i) => org(String(i + 1), i ? "2015-01-01" : "2025-06-01", { phone: "5855550199" }));
    expect(judge(...chain)).toEqual({ 1: "larger" });
    expect(judge(org("1", "2025-06-01", { name: "Mercy Hospital Rehab" }))).toEqual({ 1: "larger" });
  });
});

describe("registry files", () => {
  const titles = ["NPI", "Entity Type Code", "Provider Organization Name (Legal Business Name)", "Provider Other Organization Name", "Provider First Line Business Practice Location Address", "Provider Second Line Business Practice Location Address",
    ...["City Name", "State Name", "Postal Code", "Telephone Number"].map((x) => `Provider Business Practice Location Address ${x}`), "Provider Enumeration Date", "Last Update Date", "NPI Deactivation Date", "NPI Reactivation Date",
    "Authorized Official Last Name", "Authorized Official First Name", "Authorized Official Title or Position", "Authorized Official Telephone Number", "Parent Organization LBN",
    ...Array.from({ length: 15 }, (_, i) => [`Healthcare Provider Taxonomy Code_${i + 1}`, `Healthcare Provider Primary Taxonomy Switch_${i + 1}`]).flat()];
  const q = (v: string[]) => v.map((x) => `"${x}"`).join(",");
  const line = (x: Record<string, string>) => q(titles.map((t) => x[t] ?? ""));
  const read = registryReader(q(titles));
  const base = { NPI: "1234567893", "Entity Type Code": "2", "Provider Organization Name (Legal Business Name)": 'JOE ""THE PT"" LLC', "Provider First Line Business Practice Location Address": "1 MAIN ST",
    "Provider Business Practice Location Address Postal Code": "146091234", "Provider Business Practice Location Address Telephone Number": "1-585-555-0100", "Provider Enumeration Date": "06/05/2025",
    "Healthcare Provider Taxonomy Code_1": "122300000X", "Healthcare Provider Primary Taxonomy Switch_1": "N", "Healthcare Provider Taxonomy Code_2": "225100000X", "Healthcare Provider Primary Taxonomy Switch_2": "Y" };
  it("reads by column title and uses the main specialty", () => {
    expect(read(line(base))).toMatchObject({ org: { name: 'JOE "THE PT" LLC', specialty: "PT", zip: "14609", phone: "5855550100", enumerated: "2025-06-05" } });
    expect(read(line({ ...base, "Healthcare Provider Primary Taxonomy Switch_1": "Y", "Healthcare Provider Primary Taxonomy Switch_2": "N" }))).toBeNull();
    expect(read(line({ ...base, "NPI Deactivation Date": "07/01/2025" }))).toBeNull();
    expect(read(line({ ...base, "Entity Type Code": "1" }))).toEqual({ person: { npi: "1234567893", specialty: "PT", place: "1 MAIN ST|14609" } });
    expect(() => read('"1","2"')).toThrow();
    expect(() => registryReader('"NPI"')).toThrow();
  });
  it("reads extra locations", () => {
    const p = placeReader(q(["NPI", "Provider Secondary Practice Location Address- Address Line 1", "Provider Secondary Practice Location Address-  Address Line 2", ...["City Name", "State Name", "Postal Code", "Country Code (If outside U.S.)", "Telephone Number"].map((x) => `Provider Secondary Practice Location Address - ${x}`)]));
    expect(p(q(["1", "2 ELM", "", "YORK", "PA", "174010000", "US", "7175550100"]))).toEqual({ npi: "1", street: "2 ELM", city: "YORK", state: "PA", zip: "17401", phone: "7175550100" });
  });
  it("finds the files on CMS's page", () => {
    const f = findFiles(`<a href="./NPPES_Data_Dissemination_December_2026_V2.zip">x</a><a href='NPPES_Deactivated_NPI_Report_121426_V2.zip'></a>
      <a href="./NPPES_Data_Dissemination_122126_122726_Weekly_V2.zip"></a><a href="./NPPES_Data_Dissemination_120726_121326_Weekly_V2.zip"></a>`);
    expect(f.monthly).toBe("https://download.cms.gov/nppes/NPPES_Data_Dissemination_December_2026_V2.zip");
    expect(f.weekly.map((w) => w.to)).toEqual(["2026-12-13", "2026-12-27"]);
    expect(() => findFiles("")).toThrow();
    expect(coveredTo("npidata_pfile_20050523-20261213.csv")).toBe("2026-12-13");
  });
});

describe("filters and export", () => {
  it("opens on New York with urgent care off, and respects a cleared form", () => {
    expect(readFilters({})).toMatchObject({ state: "NY", specialties: ["PT", "OT", "SLP", "POD", "ORTHO"], kinds: ["new", "expanding"], period: "90", size: "nosolo" });
    const f = readFilters({ go: "1", state: "", sp: ["UC", "bad"], size: "5" });
    expect(f).toMatchObject({ state: "", specialties: ["UC"], kinds: [], size: "5" });
    expect(readFilters(Object.fromEntries([...new URLSearchParams(toQuery(f))].map(([k, v]) => [k, v])))).toEqual(f);
  });
  it("keeps spreadsheet formulas from running", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("Smith, PT")).toBe('"Smith, PT"');
    expect(csvCell(null)).toBe("");
  });
});
