/**
 * Every CMS file this app loads, pinned to an exact release.
 * Phase 4's sync job will watch for newer ones.
 */
/** Raise this when RVU or GPCI parsing changes, so data already loaded is loaded again. */
export const PFS_LOADER_REV = 2;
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
}

export const PFS_SOURCES: PfsSource[] = [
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
export const EXPECTED_FILE_CF: Record<string, { standard: string; qp: string }> = {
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
