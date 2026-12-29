import { describe, expect, it } from "vitest";
import { apiQuery } from "../lib/cms/data-api";
import { rankBillers, type Link } from "../lib/coding/finder";
import { professionOf } from "../lib/coding/professions";
import { toCodingRow, toGroupRow, type NamedRow } from "../lib/coding/rows";
import { buildLinks, buildPeers, codeMix, percentile, standing, type CodingRow } from "../lib/coding/stats";

const row = (npi: string, code: string, services: number, days: number, x: Partial<NamedRow> = {}): NamedRow =>
  ({ npi, code, services, days, state: "NY", organization: false, drug: false, name: `N${npi}`, city: "Rochester", type: "", facility: false, ...x });

describe("code mix", () => {
  it("combines settings, leaves drugs out and works out units per patient day", () => {
    const m = codeMix([row("1", "97530", 60, 30), row("1", "97530", 20, 10, { facility: true }), row("1", "97110", 20, 20), row("1", "J1100", 900, 1, { drug: true })]);
    expect(m.services).toBe(100);
    expect(m.codes.map((c) => [c.code, c.share, c.perDay])).toEqual([["97530", 0.8, 2], ["97110", 0.2, 1]]);
  });
  it("does not divide by zero", () => expect(codeMix([])).toEqual({ codes: [], services: 0 }));
});

describe("peer ranges", () => {
  it("interpolates percentiles", () => {
    expect(percentile([0, 10], 0.1)).toBe(1);
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([7], 0.9)).toBe(7);
  });
  it("counts people once, ignores organizations and hides thin groups", () => {
    const rows: CodingRow[] = [];
    // 11 people whose 97530 share is 0%, 10% ... 100%: the first has none on file.
    for (let i = 0; i <= 11; i++) {
      if (i > 0) rows.push(row(`p${i}`, "97530", i * 5, i * 5, { state: i < 3 ? "PA" : "NY" }));
      rows.push(row(`p${i}`, "97110", 100 - i * 5, 50, { state: i < 3 ? "PA" : "NY" }));
    }
    rows.push(row("org", "97530", 1e6, 1, { organization: true }));
    const us = buildPeers(rows).filter((r) => r.state === "");
    const ot = us.find((r) => r.code === "97530")!;
    expect(ot).toMatchObject({ billers: 11, peers: 12, services: 330, totalServices: 1200 });
    expect(ot.share.map((s) => +s.toFixed(4))).toEqual([0.1, 0.3, 0.5]);
    expect(buildPeers(rows).some((r) => r.state !== "")).toBe(false); // 3 and 9 people are too few
  });
  it("judges a value against the range", () => {
    expect([0.05, 0.1, 0.3, 0.5, 0.51].map((v) => standing(v, [0.1, 0.3, 0.5]))).toEqual(["low", "usual", "usual", "usual", "high"]);
  });
});

describe("group links", () => {
  const g = (npi: string, pacId: string, name = pacId) => ({ npi, pacId, name, enrollmentId: `O${pacId}`, state: "NY" });
  it("trusts a group only when it is the only one all year", () => {
    const l = buildLinks([[g("1", "A", "OLD"), g("2", "A"), g("9", "Z")], [g("1", "A", "NEW"), g("2", "B"), g("3", "B")]], new Set(["1", "2", "3"]));
    expect(l.clinicians).toEqual([{ npi: "1", pacId: "A", sole: true }, { npi: "2", pacId: "A", sole: false }, { npi: "2", pacId: "B", sole: false }, { npi: "3", pacId: "B", sole: true }]);
    expect(l.practices.map((p) => p.name)).toEqual(["A", "B"].map((x) => (x === "A" ? "NEW" : "B")));
  });
  it("ranks without guessing where shared clinicians' services went", () => {
    const link = (npi: string, pac_id: string, sole: boolean): Link => ({ npi, pac_id, sole, name: `G${pac_id}`, npis: [] });
    const r = rankBillers(
      [row("1", "97530", 100, 50), row("1", "97530", 10, 5, { facility: true }), row("2", "97530", 500, 100), row("3", "97530", 40, 40), row("4", "97530", 70, 35, { organization: true })],
      [link("1", "A", true), link("2", "A", false), link("2", "B", false)]);
    expect(r.rows.map((x) => [x.kind, x.id, x.services, x.clinicians, x.shared])).toEqual([["practice", "A", 110, 1, 1], ["organization", "4", 70, 1, 0], ["individual", "3", 40, 1, 0]]);
    expect(r.unassigned).toEqual({ clinicians: 1, services: 500 });
    expect(r.rows.reduce((s, x) => s + x.services, 0) + r.unassigned.services).toBe(r.total);
  });
});

describe("CMS rows", () => {
  const raw = { Rndrng_NPI: "1003051665", Rndrng_Prvdr_Ent_Cd: "I", HCPCS_Cd: "97110", Tot_Srvcs: "301", Tot_Bene_Day_Srvcs: "150" };
  it("refuses blanks instead of reading them as zero", () => {
    expect(toCodingRow(raw)).toMatchObject({ services: 301, days: 150, organization: false });
    expect(() => toCodingRow({ ...raw, Tot_Srvcs: "" })).toThrow();
    expect(() => toCodingRow({ ...raw, Rndrng_Prvdr_Ent_Cd: undefined })).toThrow();
  });
  it("keeps reassignments only", () => {
    const r = { "Individual NPI": 1003265620, "Group PAC ID": 5092721381, "Record Type": "Reassignment" };
    expect(toGroupRow(r)).toMatchObject({ npi: "1003265620", pacId: "5092721381" });
    expect(toGroupRow({ ...r, "Record Type": "Physician Assistant" })).toBeNull();
  });
  it("recognizes professions despite CMS's different wording", () => {
    expect(professionOf("Occupational Therapist In Private Practice")?.id).toBe("OT");
    expect(professionOf("Registered Dietitian or Nutrition Professional")?.id).toBe("RD");
    expect(professionOf("Internal Medicine")).toBeNull();
  });
  it("builds the filters CMS documents", () => {
    const q = apiQuery({ equals: { HCPCS_Cd: "97530" }, in: { NPI: ["1", "2"] } }, ["NPI"]);
    expect(q.get("filter[HCPCS_Cd]")).toBe("97530");
    expect(q.getAll("filter[f0][condition][value][]")).toEqual(["1", "2"]);
    expect(() => apiQuery({ in: { NPI: Array(101).fill("1") } })).toThrow();
    const full = apiQuery({ in: { ENRLMT_ID: Array(100).fill("O20060223000343") } }, ["ENRLMT_ID", "NPI"]);
    expect(full.toString().length).toBeLessThan(7500);
  });
});
