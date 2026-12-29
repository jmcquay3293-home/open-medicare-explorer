import { describe, expect, it } from "vitest";
import { businessSearch, personSearch, tradeName } from "../lib/lookup";

const q = (url: string) => { const u = new URL(url); expect(u.origin + u.pathname).toBe("https://www.google.com/search"); return u.searchParams.get("q"); };
describe("web searches", () => {
  it("drops legal endings but keeps the profession", () => {
    expect(["EVOLVE PHYSICAL THERAPY, PLLC", "Genesee Valley Physical Therapy & Sports Rehab., P.C.", "SHAWN PURIFOY, M.D., P.A.", "COMPREHENSIVE UROLOGIC CARE S C", "ACME PT PC", "NORTHWEST REHAB CENTER, INC., P.S.", "U DISTRICT PT", "LLC"].map(tradeName))
      .toEqual(["EVOLVE PHYSICAL THERAPY", "Genesee Valley Physical Therapy & Sports Rehab.", "SHAWN PURIFOY, M.D.", "COMPREHENSIVE UROLOGIC CARE", "ACME PT", "NORTHWEST REHAB CENTER", "U DISTRICT PT", "LLC"]);
  });
  it("searches a practice by its public name and street, without the suite", () => {
    expect(q(businessSearch({ name: "SMITH & JONES PT PC", dba: "Peak Rehab", street: "2300 BUFFALO RD, BLDG. 100C", city: "ROCHESTER", state: "NY" }))).toBe("Peak Rehab 2300 BUFFALO RD ROCHESTER NY");
    expect(["4440 PGA BLVD # 600C", "1317 3RD AVE FL 9", "490 S SAN VICENTE BLVD STE 3", "850 HENRY ST", "12 UNITED WAY"].map((street) => q(businessSearch({ name: "A&B", street })))).toEqual(["A&B 4440 PGA BLVD", "A&B 1317 3RD AVE", "A&B 490 S SAN VICENTE BLVD", "A&B 850 HENRY ST", "A&B 12 UNITED WAY"]);
    expect(q(businessSearch({ name: "South Shore Family Practice", street: "", city: "", state: "NY" }))).toBe("South Shore Family Practice NY");
  });
  it("searches a person on LinkedIn, without middle initials", () => {
    expect(q(personSearch({ name: "JOHN Q. O'NEIL JR", work: "Physical therapy", city: "ROCHESTER", state: "NY" }))).toBe("site:linkedin.com/in JOHN O'NEIL JR Physical therapy ROCHESTER NY");
    expect(q(personSearch({ name: "J SMITH" }))).toBe("site:linkedin.com/in J SMITH");
  });
});
