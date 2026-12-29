import { describe, expect, it } from "vitest";
import { dashUrl, fieldsOf, readDash } from "../lib/dashboard/filters";
import { matchNewcomers } from "../lib/prospects/newcomers";
import { placeKey, type Org, type Person } from "../lib/prospects/registry";
import type { Owner } from "../lib/prospects/owners";

const org = (npi: string, name: string, phone: string, x: Partial<Org> = {}): Org => ({ npi, name, dba: "", specialty: "PT", street: `${npi} Main St`, street2: "", city: "Rochester", state: "NY", zip: "14609", phone, official: "", title: "", officialPhone: "", parent: "", enumerated: "2012-01-01", updated: "", ...x });
const person = (npi: string, phone: string, x: Partial<Person> = {}): Person => ({ npi, specialty: "PT", place: "", city: "Rochester", state: "NY", phone, enumerated: "2026-12-20", ...x });
const match = (p: Person, orgs: Org[], owners: Partial<Owner>[] = []) => matchNewcomers([p], new Map(orgs.map((o) => [o.npi, o])), owners as Owner[], () => []).get(p.npi);

describe("matching new clinicians to practices", () => {
  const acme = org("1", "Acme PT", "5551"), rival = org("2", "Rival PT", "5551");
  it("trusts a phone number only one practice uses", () => {
    expect(match(person("9", "5551"), [acme])).toEqual({ name: "Acme PT", npi: "1", owner: null, sure: true });
    expect(match(person("9", "5551"), [acme, rival])).toBeUndefined();
    expect(match(person("9", ""), [org("1", "Acme PT", "")])).toBeUndefined();
  });
  it("counts two registrations of one owner as one practice", () => {
    expect(match(person("9", "5551"), [acme, rival], [{ id: "77", name: "Acme Group", npis: ["1", "2"], mix: { PT: 4 } }])).toMatchObject({ name: "Acme Group", owner: "77" });
  });
  it("falls back to the address, marked as less certain", () =>
    expect(match(person("9", "", { place: placeKey("1 Main Street, Suite 4", "14609") }), [acme])).toMatchObject({ npi: "1", sure: false }));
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
