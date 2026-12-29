import { describe, expect, it } from "vitest";
import { dashUrl, fieldsOf, readDash } from "../lib/dashboard/filters";
import { matchNewcomers } from "../lib/prospects/newcomers";
import { placeKey, unitOf, type Org, type Person } from "../lib/prospects/registry";
import type { Owner } from "../lib/prospects/owners";

const org = (npi: string, name: string, phone: string, x: Partial<Org> = {}): Org => ({ npi, name, dba: "", specialty: "PT", street: `${npi} Main St`, street2: "", city: "Rochester", state: "NY", zip: "14609", phone, official: "", title: "", officialPhone: "", parent: "", enumerated: "2012-01-01", updated: "", ...x });
const person = (npi: string, phone: string, x: Partial<Person> = {}): Person => ({ npi, specialty: "PT", place: "", city: "Rochester", state: "NY", phone, enumerated: "2026-12-20", updated: "2026-12-20", unit: "", ...x });
const match = (p: Person, orgs: Org[], owners: Partial<Owner>[] = []) => matchNewcomers([p], new Map(orgs.map((o) => [o.npi, o])), owners as Owner[], () => []).get(p.npi);

describe("matching new clinicians to practices", () => {
  const acme = org("1", "Acme PT", "5551"), rival = org("2", "Rival PT", "5551");
  it("trusts a phone number only one practice uses", () => {
    expect(match(person("9", "5551"), [acme])).toEqual({ name: "Acme PT", npi: "1", owner: null, sure: true, institution: false });
    expect(match(person("9", "5551"), [acme, rival])).toBeUndefined();
    expect(match(person("9", ""), [org("1", "Acme PT", "")])).toBeUndefined();
  });
  it("counts two registrations of one owner as one practice", () => {
    expect(match(person("9", "5551"), [acme, rival], [{ id: "77", name: "Acme Group", npis: ["1", "2"], mix: { PT: 4 } }])).toMatchObject({ name: "Acme Group", owner: "77" });
  });
  it("falls back to the address, marked as less certain", () =>
    expect(match(person("9", "", { place: placeKey("1 Main Street, Suite 4", "14609") }), [acme])).toMatchObject({ npi: "1", sure: false }));
  it("never matches two different suites", () => {
    // Found on the live site: suite 310 against suite 400, and room 603 against floor 2.
    const rockland = org("1", "Hand Therapy", "", { street: "254 S MAIN STREET, SUITE 400" }), here = placeKey("254 S MAIN ST STE 310", "14609");
    expect(match(person("9", "", { place: here, unit: "310" }), [rockland])).toBeUndefined();
    expect(match(person("9", "", { place: here, unit: "400" }), [rockland])).toMatchObject({ npi: "1", sure: false });
    expect(match(person("9", "", { place: here }), [rockland])).toMatchObject({ npi: "1", sure: false });
    expect(["14 W 26TH ST RM 603", "1 A ST FL 2", "9 B ST # 101", "9 B ST #7", "5 FLORAL AVE", "22 STEWART RD"].map(unitOf)).toEqual(["603", "2", "101", "7", "", ""]);
  });
  it("uses the address to pick between practices that share a phone number", () => {
    expect(match(person("9", "5551", { place: placeKey("2 Main St", "14609") }), [acme, rival])).toMatchObject({ name: "Rival PT", sure: true });
  });
  it("does not tie a new graduate to a university by its address", () => {
    expect(match(person("9", "", { place: placeKey("1 Main St", "14609") }), [org("1", "NEW YORK UNIVERSITY", "")])).toBeUndefined();
    expect(match(person("9", "5551"), [org("1", "NEW YORK UNIVERSITY", "5551")])).toMatchObject({ sure: true });
  });
  it("marks hospitals and nursing homes, which are not leads", () => {
    const at = (name: string) => match(person("9", "5551"), [org("1", name, "5551")])!.institution;
    expect(["MONTEFIORE MEDICAL CENTER", "THE UNITY HOSPITAL OF ROCHESTER", "JEWISH HOME OF ROCHESTER", "Hillside Nursing & Rehab", "Limitless Physical Therapy PC"].map(at)).toEqual([true, true, true, true, false]);
  });
  it("skips a practice in another field", () => {
    expect(match(person("9", "5551", { specialty: "CARD" }), [acme])).toBeUndefined();
    expect(match(person("9", "5551", { specialty: "SLP" }), [acme])).toBeDefined();
  });
});

describe("dashboard address", () => {
  it("starts on New York, the last 30 days and both NPI types", () => expect(readDash({})).toMatchObject({ state: "NY", field: "", days: "30", npi: "all", matched: "yes", sort: "date", dir: "desc" }));
  it("survives a round trip and ignores junk", () => {
    const f = readDash({ state: "", field: "therapy", npi: "1", sort: "city", dir: "desc", page: "3" });
    expect(readDash(Object.fromEntries(new URL(dashUrl(f, { page: 3 }), "http://x").searchParams))).toEqual(f);
    expect(readDash({ sort: "x; DROP", dir: "up", field: "zz", days: "9999", by: "constructor" })).toMatchObject({ sort: "date", dir: "desc", field: "", days: "30", by: "fresh" });
  });
  it("turns a clinic type into its disciplines", () => expect(fieldsOf("therapy")).toEqual(["PT", "OT", "SLP"]));
});
