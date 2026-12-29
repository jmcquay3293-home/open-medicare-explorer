import { describe, expect, it } from "vitest";
import { ownerQuery, readOwnerFilters } from "../lib/prospects/established-filters";
import { buildOwners, customerName, type Group } from "../lib/prospects/owners";
import type { Org, Person } from "../lib/prospects/registry";

const org = (npi: string, name: string, x: Partial<Org> = {}): Org => ({ npi, name, dba: "", specialty: "PT", street: `${npi} Main St`, street2: "", city: "Rochester", state: "NY", zip: "14609", phone: "", official: "", title: "", officialPhone: "", parent: "", enumerated: "2012-01-01", updated: "", ...x });
const group = (pac: string, name: string, npis: string[], who: string, x: Partial<Group> = {}): Group => ({ pac, name, states: ["NY"], npis, clinicians: [...who].map((c) => ({ npi: c, sole: c === c.toUpperCase() })), ...x });
const people = new Map([..."ABCDEFGabcdefg"].map((c) => [c, { specialty: /[ab]/i.test(c) ? "OT" : "PT", services: 100 }]));
const run = (groups: Group[], orgs: Org[], growing: string[] = []) => buildOwners(groups, new Map(orgs.map((o) => [o.npi, o])), people, () => [], (n) => growing.includes(n));

describe("owners", () => {
  it("makes one row of an owner's groups and offices, counting each person once", () => {
    const o = run([group("20", "ALPHA PT PC", ["1"], "ACD"), group("3", "BETA REHAB LLC", ["2"], "DEf")],
      [org("1", "Alpha PT PC", { official: "JO LEE", officialPhone: "5855550100" }), org("2", "Beta Rehab LLC", { official: "JO LEE", officialPhone: "5855550100" }), org("3", "ALPHA PT LLC")], ["3"]);
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ id: "3", clinicians: 5, placed: 4, services: 400, offices: 3, entities: 2, specialty: "PT", mix: { PT: 4, OT: 1 }, type: "therapy", growing: 1, since: 2012 });
    expect(o[0].fit).toEqual(["3 offices", "High Medicare volume", "May be expanding"]);
  });
  it("keeps owners apart when they share only an official's name or a billing company's phone", () => {
    expect(run([group("1", "A PT", ["1"], "CDE"), group("2", "B PT", ["2"], "FGc")], [org("1", "A PT", { official: "JO LEE" }), org("2", "B PT", { official: "JO LEE" })])).toHaveLength(2);
    const many = Array.from({ length: 11 }, (_, i) => org(String(i + 1), `P${i} PT`, { phone: "8005550100" }));
    expect(run([group("1", "P0 PT", ["1"], "CDE"), group("2", "P1 PT", ["2"], "FGc")], many)).toHaveLength(2);
  });
  it("does not chain strangers through a shared phone or a hospital", () => {
    const a = group("1", "Acme PT", ["1"], "CDE"), b = group("2", "Zenith PT", ["2"], "FGc"), n = (x: Partial<Org>, y: Partial<Org>, names = ["Acme PT", "Zenith PT"]) => run([a, b], [org("1", names[0], x), org("2", names[1], y)]).length;
    const phone = "5855550100";
    expect(n({ phone, official: "JO LEE" }, { phone, official: "AL RAY" })).toBe(2);
    expect(n({ phone, official: "JO LEE" }, { phone, official: "JO LEE" })).toBe(1);
    expect(n({ phone }, { phone }, ["Acme PT", "Acme Rehab"])).toBe(1);
    expect(n({ phone }, { phone }, ["Physical Therapy of Troy", "Physical Therapy of Rome"])).toBe(2);
    expect(n({ official: "JO LEE", officialPhone: phone }, { official: "JO LEE", officialPhone: phone }, ["Mercy Hospital", "Zenith PT"])).toBe(2);
  });
  it("lists the states of its offices, not of its clinicians' other jobs", () => {
    expect(run([group("1", "A PT", ["1"], "CDE", { states: ["FL", "NY"] })], [org("1", "A PT")])[0].states).toEqual(["NY"]);
  });
  it("adds offices its own clinicians share, and only suggests the rest", () => {
    const at: Record<string, string> = { C: "9 ELM ST|14609", D: "9 ELM ST|14609", E: "5 HOME RD|14609", F: "2 MAIN ST|14609", G: "2 MAIN ST|14609", c: "7 OAK ST|14609", d: "7 OAK ST|14609", A: "1 MAIN ST|14609" };
    const orgs = [org("1", "Acme PT"), org("2", "Rival PT")];
    const [o] = buildOwners([group("1", "Acme PT", ["1"], "ACDEFGcd")], new Map(orgs.map((x) => [x.npi, x])), people, () => [], () => false, (n) => (at[n] ? { place: at[n], city: "Webster", state: "NY" } : undefined));
    // Its own address and the shared one count. A lone address and a rival's do not. People who also bill elsewhere are ignored.
    expect(o).toMatchObject({ offices: 2, possible: 2, cities: ["ROCHESTER", "WEBSTER"] });
  });
  it("trusts a new clinician's phone number, but not an address alone", () => {
    const p = (npi: string, x: Partial<Person>): Person => ({ npi, specialty: "PT", place: "", city: "", state: "NY", phone: "", enumerated: "2026-11-01", updated: "2026-11-01", unit: "", ...x });
    const phone = "5855550100", orgs = [org("1", "Acme PT", { phone }), org("2", "Rival PT", { street: "8 Oak St" }), org("3", "Other PT", { street: "8 Oak St" })];
    const list = [p("n1", { phone }), p("n2", { phone, enumerated: "2026-12-01", place: "1 MAIN ST|14609" }), p("n3", { place: "1 MAIN ST|14609" }), p("n4", { phone, specialty: "POD" }), p("n5", { place: "8 OAK ST|14609" })];
    const made = buildOwners([group("1", "Acme PT", ["1"], "CDE"), group("2", "Rival PT", ["2"], "FGc")], new Map(orgs.map((x) => [x.npi, x])), people, () => [], () => false, () => undefined, list);
    expect(made.map((o) => [o.name, o.joined, o.joinedPossible])).toEqual([["Acme PT", ["n2 2026-12-01", "n1 2026-11-01"], 1], ["Rival PT", [], 0]]);
  });
  it("tells hospitals and unclear clinics from practices", () => {
    const type = (name: string, specialty: string) => run([group("1", name, ["1"], "CDE")], [org("1", name, { specialty })])[0].type;
    expect(["Mercy Hospital", "Acme PT PC", "Family First Medical Center", "Big Clinic PA", "Peak Rehab LLC"].map((n, i) => type(n, ["PT", "PT", "FM", "", ""][i]))).toEqual(["hospital", "therapy", "physician", "other", "therapy"]);
    // Found on the live list: these employ therapists, so they passed for therapy practices.
    for (const n of ["Jewish Home of Rochester", "Reliant Senior Living LLC", "Riverview Lutheran Retirement Community", "United Cerebral Palsy of New York City Inc", "Fairport Baptist Homes", "Iroquois Nursing Home Inc"]) expect([n, type(n, "PT")]).toEqual([n, "care"]);
    for (const n of ["PT and OT for Senior Rehab at Home PLLC", "County Physical Therapy LLC", "Atlantic Rehabilitation Center", "Excellent Homecare of NJ LLC", "Lifecare Physical Therapy"]) expect([n, type(n, "PT")]).toEqual([n, "therapy"]);
  });
  it("still lists a group whose registration is gone", () => {
    expect(run([group("1", "Gone PT PC", [], "CDE")], [])[0]).toMatchObject({ name: "Gone PT PC", offices: 0, state: "NY", phone: "", since: null });
  });
  it("flags customers by name and state only where it can", () => {
    expect(customerName("LATTIMORE OF X PHYSICAL THERAPY PLLC", ["NY"])).toBe("Lattimore");
    expect(customerName("Evolution Physical Therapy, P.C.", ["NY"])).toBe("");
    expect(customerName("Revolution Physical Therapy", ["CA"])).toBe("");
  });
  it("keeps filters through a link", () => {
    expect(readOwnerFilters({})).toMatchObject({ state: "NY", size: "3-49", places: "2", types: ["therapy"], customers: false });
    const f = readOwnerFilters({ go: "1", sp: ["GI"], type: "hospital", customers: "1", size: "50", places: "2?", sort: "offices" });
    const q = new URLSearchParams(ownerQuery(f));
    expect(readOwnerFilters(Object.fromEntries([...new Set(q.keys())].map((k) => [k, q.getAll(k)])))).toEqual(f);
  });
});
