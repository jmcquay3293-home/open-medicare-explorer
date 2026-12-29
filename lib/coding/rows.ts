import { num, str, type RawRow } from "../cms/data-api";
import type { CodingRow, GroupRow } from "./stats";

export const CODING_COLUMNS = ["Rndrng_NPI", "Rndrng_Prvdr_Last_Org_Name", "Rndrng_Prvdr_First_Name", "Rndrng_Prvdr_Ent_Cd", "Rndrng_Prvdr_City",
  "Rndrng_Prvdr_State_Abrvtn", "Rndrng_Prvdr_Type", "HCPCS_Cd", "HCPCS_Drug_Ind", "Place_Of_Srvc", "Tot_Srvcs", "Tot_Bene_Day_Srvcs"] as const;

export interface NamedRow extends CodingRow { name: string; city: string; type: string; facility: boolean }

export function toCodingRow(r: RawRow): NamedRow {
  const npi = str(r, "Rndrng_NPI"), code = str(r, "HCPCS_Cd").toUpperCase(), entity = str(r, "Rndrng_Prvdr_Ent_Cd");
  if (!/^\d{10}$/.test(npi) || !code || !/^[IO]$/.test(entity)) throw new Error("data.cms.gov: a billing row has no NPI, code or entity type");
  return {
    npi, code, state: str(r, "Rndrng_Prvdr_State_Abrvtn"), city: str(r, "Rndrng_Prvdr_City"), type: str(r, "Rndrng_Prvdr_Type"),
    organization: entity === "O", drug: str(r, "HCPCS_Drug_Ind") === "Y", facility: str(r, "Place_Of_Srvc") === "F",
    name: [str(r, "Rndrng_Prvdr_First_Name"), str(r, "Rndrng_Prvdr_Last_Org_Name")].filter(Boolean).join(" "),
    services: num(r, "Tot_Srvcs"), days: num(r, "Tot_Bene_Day_Srvcs"),
  };
}

export const GROUP_COLUMNS = ["Group PAC ID", "Group Enrollment ID", "Group Legal Business Name", "Group State Code", "Record Type", "Individual NPI", "Individual Total Employer Associations"] as const;

/**
 * A PA can be tied to a group by an employment record instead of a reassignment,
 * because PAs could not assign their billing until 2022. Both say who bills for them.
 */
export function toGroupRow(r: RawRow): GroupRow | null {
  if (!/^(Reassignment|Physician Assistant)$/.test(str(r, "Record Type"))) return null;
  const npi = str(r, "Individual NPI"), pacId = str(r, "Group PAC ID");
  if (!/^\d{10}$/.test(npi) || !/^\d{6,12}$/.test(pacId)) return null;
  return { npi, pacId, enrollmentId: str(r, "Group Enrollment ID"), name: str(r, "Group Legal Business Name"), state: str(r, "Group State Code"), total: num(r, "Individual Total Employer Associations") };
}
