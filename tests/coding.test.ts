import { describe, expect, it } from "vitest";
import { apiQuery } from "../lib/cms/data-api";
import { rankBillers } from "../lib/coding/finder";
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
  it("compares surgery centers with each other", () => {
    const rows = Array.from({ length: 11 }, (_, i) => row(`o${i}`, "66984", 10, 10, { organization: true })).concat(row("p", "66984", 1e6, 1));
    expect(buildPeers(rows, true).find((r) => r.state === "")).toMatchObject({ billers: 11, services: 110 });
  });
  it("judges a value against the range", () => {
    expect([0.05, 0.1, 0.3, 0.5, 0.51].map((v) => standing(v, [0.1, 0.3, 0.5]))).toEqual(["low", "usual", "usual", "usual", "high"]);
  });
});

describe("group links", () => {
  const g = (npi: string, pacId: string, total = 1, name = pacId, state = "NY") => ({ npi, pacId, name, enrollmentId: `O${pacId}`, state, total });
  const ny = (...npis: string[]) => new Map(npis.map((n) => [n, new Set(["NY"])]));
  const placed = (l: ReturnType<typeof buildLinks>) => l.clinicians.map((c) => [c.npi, c.pacId, c.sole, c.basis]);
  it("trusts a group only when it is the only one all year", () => {
    const l = buildLinks([[g("1", "A", 1, "OLD"), g("2", "A"), g("9", "Z")], [g("1", "A", 1, "NEW"), g("2", "B"), g("3", "B")]], [], ny("1", "2", "3"));
    expect(placed(l)).toEqual([["1", "A", true, 2024], ["2", "A", false, 2024], ["2", "B", false, 2024], ["3", "B", true, 2024]]);
    expect(l.practices.map((p) => p.name)).toEqual(["NEW", "B"]);
  });
  it("does not trust a list that CMS's own count says is incomplete", () => {
    expect(placed(buildLinks([[g("1", "A", 5)]], [], ny("1")))).toEqual([["1", "A", false, 2024]]);
    expect(placed(buildLinks([[g("1", "A", 1)], [g("1", "A", 2)]], [], ny("1")))).toEqual([["1", "A", false, 2024]]);
  });
  it("does not place a clinician with a group from a state where they do not bill", () => {
    expect(placed(buildLinks([[g("1", "A")]], [], new Map([["1", new Set(["MA"])]])))).toEqual([["1", "A", false, 2024]]);
  });
  it("fills gaps from the later file only when that file proves reliable", () => {
    const known = Array.from({ length: 10 }, (_, i) => g(`k${i}`, "A")), people = ny("x", ...known.map((k) => k.npi));
    const good = buildLinks([known], [...known.map((k) => ({ ...k })).slice(1), g("k0", "B"), g("x", "B")], people);
    expect(good.check).toEqual({ compared: 10, same: 9 });
    expect(placed(good).at(0)).toEqual(["x", "B", true, 2026]);
    expect(placed(good).at(1)).toEqual(["k0", "A", true, 2024]); // the 2024 record still wins
    const bad = buildLinks([known], [...known.slice(2), g("k0", "B"), g("k1", "B"), g("x", "B")], people);
    expect(bad.usedLater).toBe(false);
    expect(placed(bad).at(0)).toEqual(["x", "B", false, 2026]);
  });
  it("ranks without guessing where unclear services went", () => {
    const link = (npi: string, pac_id: string, sole: boolean) => ({ npi, pac_id, sole, name: `G${pac_id}`, npis: [], city: "" });
    const use = (npi: string, services: number) => ({ npi, services, days: services / 2 });
    const r = rankBillers([use("1", 110), use("2", 500), use("3", 40), use("4", 70), use("5", 9)],
      [link("1", "A", true), link("2", "A", false), link("2", "B", false), link("5", "C", false)],
      [{ npi: "3", name: "S", city: "", organization: false }, { npi: "4", name: "O", city: "", organization: true }]);
    expect(r.rows.map((x) => [x.kind, x.id, x.services, x.clinicians, x.unclear, x.most])).toEqual([
      ["practice", "A", 110, 1, 1, 610], ["organization", "4", 70, 1, 0, 70], ["individual", "3", 40, 1, 0, 40], ["practice", "B", 0, 0, 1, 500], ["practice", "C", 0, 0, 1, 9]]);
    expect(r.unplaced).toEqual({ clinicians: 2, services: 509 });
    expect(r.rows.reduce((s, x) => s + x.services, 0) + r.unplaced.services).toBe(r.total);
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
    const r = { "Individual NPI": 1003265620, "Group PAC ID": 5092721381, "Record Type": "Reassignment", "Individual Total Employer Associations": "4" };
    expect(toGroupRow(r)).toMatchObject({ npi: "1003265620", pacId: "5092721381", total: 4 });
    expect(toGroupRow({ ...r, "Record Type": "Physician Assistant" })).toBeNull();
  });
  it("recognizes professions despite CMS's different wording", () => {
    expect(professionOf("Occupational Therapist In Private Practice")?.id).toBe("OT");
    expect(professionOf("Registered Dietitian or Nutrition Professional")?.id).toBe("RD");
    expect(professionOf("Internal Medicine")).toBeNull();
    expect(["Podiatry", "Orthopedic Surgery", "Family Practice", "Interventional Cardiology", "Gastroenterology", "Urology", "Ambulatory Surgical Center"].map((t) => professionOf(t)?.id))
      .toEqual(["POD", "ORTHO", "FM", "CARD", "GI", "URO", "ASC"]);
    // "Neurology" contains "urology", and heart surgery is not cardiology.
    expect(["Neurology", "Cardiac Surgery", "Marriage and Family Therapist"].map(professionOf)).toEqual([null, null, null]);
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
