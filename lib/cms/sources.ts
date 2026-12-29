/**
 * Every CMS file this app loads, pinned to an exact release.
 * Phase 4's sync job will watch for newer ones.
 */
/** Raise this when RVU or GPCI parsing changes, so data already loaded is loaded again. */
export const PFS_LOADER_REV = 3;
/** The same, for the ZIP file. */
export const ZIP_LOADER_REV = 2;

export interface PfsSource {
  version: string;
  quarter: string;
  from: string;
  to: string;
  url: string;
  workGpciFloor: string | null;
  note: string | null;
  /** Set when loaded only to compare with that year of provider data. */
  compareYear?: number;
  earlyCf?: string;
}

export const PFS_SOURCES: PfsSource[] = [
  {
    // Matches the year of PROVIDER_SOURCE below. Load the new year here whenever that changes.
    version: "RVU24D",
    quarter: "2024Q4",
    from: "2024-03-09",
    to: "2024-12-31",
    url: "https://www.cms.gov/files/zip/rvu24d.zip",
    workGpciFloor: "1.000",
    note: null,
    compareYear: 2024,
    earlyCf: "32.7442", // January 1 to March 8, 2024
  },
  {
    version: "RVU26D",
    quarter: "2026Q4",
    from: "2026-10-01",
    to: "2026-12-31",
    url: "https://www.cms.gov/files/zip/rvu26d-updated-08-26-2026.zip",
    workGpciFloor: "1.000",
    note: null,
  },
  {
    version: "RVU27A",
    quarter: "2027Q1",
    from: "2027-01-01",
    to: "2027-03-31",
    url: "https://www.cms.gov/files/zip/rvu27a-updated-12-17-2026.zip",
    // H.R. 1520, signed 2026-12-12, set these rates and the 1.0 work GPCI floor
    // for January 1 to March 31, 2027 only. CMS's 12/17 file already includes them.
    workGpciFloor: "1.000",
    note: "This rate includes the 2.365% increase (1.864% for qualifying APM participants) from a law signed December 12, 2026 (H.R. 1520). The increase covers services through March 31, 2027.",
  },
];

/** The conversion factors CMS published, used to catch a changed or misread file. */
export const EXPECTED_FILE_CF: Record<string, { standard: string; qp: string | null }> = {
  RVU24D: { standard: "33.2875", qp: null },
  RVU26D: { standard: "33.4009", qp: "33.5675" },
  RVU27A: { standard: "33.4002", qp: "33.5691" },
};

export const ZIP_SOURCE = {
  version: "ZIP5 updated 11/19/2026",
  url: "https://www.cms.gov/files/zip/zip-code-carrier-locality-file-updated-11-19-2026.zip",
};

export const PSPS_SOURCE = {
  version: "PSPS 2025",
  year: 2025,
  uuid: "164fc736-4179-4100-9f79-592b69e41975",
  url: "https://data.cms.gov/sites/default/files/2026-08/9b162c16-c383-44a6-99be-bac6b8951726/Physician_Supplier_Procedure_Summary_2025.csv",
};

/**
 * Medicare Physician & Other Practitioners, by Provider and Service. Queried live.
 * This is the id of the 2024 release, not CMS's "latest" id: "latest" moves to a
 * new year without notice, and would then be compared with the wrong year's fees.
 */
export const PROVIDER_SOURCE = {
  dataset: "Medicare Physician & Other Practitioners",
  version: "2024",
  uuid: "335e5f35-eca6-482d-87b3-f99883e213e3",
  url: "https://data.cms.gov/provider-summary-by-type-of-service/medicare-physician-other-practitioners/medicare-physician-other-practitioners-by-provider-and-service",
};

/** The same data for earlier years, for trends. Each id is that year's fixed release. */
export const PROVIDER_YEARS: { year: number; uuid: string }[] = [
  { year: 2019, uuid: "867b8ac7-ccb7-4cc9-873d-b24340d89e32" },
  { year: 2020, uuid: "c957b49e-1323-49e7-8678-c09da387551d" },
  { year: 2021, uuid: "31dc2c47-f297-4948-bfb4-075e1bec3a02" },
  { year: 2022, uuid: "e650987d-01b7-4f09-b75e-b0b075afbf98" },
  { year: 2023, uuid: "0e9f2f2b-7bf9-451a-912c-e02e654dd725" },
  { year: 2024, uuid: PROVIDER_SOURCE.uuid },
];

/** Raise this when the coding pattern math changes, so it is worked out again. */
export const CODING_LOADER_REV = 4;
export const CODING_SOURCE = {
  dataset: "Coding ranges by specialty",
  version: PROVIDER_SOURCE.version,
  uuid: PROVIDER_SOURCE.uuid,
  url: PROVIDER_SOURCE.url,
};
/** Which groups each clinician assigned their billing to. The two lists are from both ends of the billing year. */
export const GROUP_SOURCE = {
  dataset: "Clinician to group links",
  version: "January 2024, January 2025 and April 2026",
  snapshots: ["df40e019-20dc-4a6f-96ae-8369a8c2da65", "a30bd9d4-1ad1-4bb1-b9d4-d31507095f47"],
  url: "https://data.cms.gov/provider-characteristics/medicare-provider-supplier-enrollment/revalidation-clinic-group-practice-reassignment",
};
/**
 * The group lists nearest the start and end of each billing year, for a practice's
 * team in that year. CMS offers none from before January 2022, and none for January 2023.
 */
const LISTS = { jan22: "713e0294-e793-42b5-8c63-5f5723fe7ad1", dec22: "c3ddc2e3-901c-4549-8d6b-21db3a95a998", jan24: GROUP_SOURCE.snapshots[0], jan25: GROUP_SOURCE.snapshots[1] };
export const TEAM_YEARS: { year: number; lists: string[] }[] = [
  { year: 2021, lists: [LISTS.jan22] }, { year: 2022, lists: [LISTS.jan22, LISTS.dec22] }, { year: 2023, lists: [LISTS.dec22, LISTS.jan24] }, { year: 2024, lists: [LISTS.jan24, LISTS.jan25] },
];
/** CMS's complete Medicare enrollment list, April 1, 2026: the oldest one after 2022 that CMS still offers. */
export const ENROLLMENT_SOURCE = {
  uuid: "7fa94d4b-12ec-4a05-a09f-572b94147179",
  reassignments: "https://data.cms.gov/sites/default/files/2026-04/PPEF_Reassignment_Extract_2026.04.01.csv",
};

export const NPPES_SOURCE = {
  dataset: "NPPES NPI Registry",
  version: "API 2.1",
  url: "https://npiregistry.cms.hhs.gov/",
};

/** How many rows sync_metadata holds when everything is in place. */
export const DATASET_COUNT = PFS_SOURCES.length + 7;
