-- Open Medicare Explorer schema. Safe to run repeatedly.

-- One row per CMS fee schedule release, with the service dates it covers.
CREATE TABLE IF NOT EXISTS pfs_release (
  source_version     text PRIMARY KEY,            -- e.g. RVU26D
  effective_quarter  text NOT NULL,               -- e.g. 2026Q4
  effective_from     date NOT NULL,
  effective_to       date NOT NULL,
  work_gpci_floor    numeric(5,3),
  adjustment_note    text,
  compare_year       smallint,                    -- set when loaded only to compare with that year of provider data
  early_cf           numeric(9,4),                -- lower factor in force earlier that year, if it changed
  CHECK (effective_from <= effective_to)
);

CREATE TABLE IF NOT EXISTS pfs_rvu (
  source_version       text NOT NULL REFERENCES pfs_release ON DELETE CASCADE,
  hcpcs_code           text NOT NULL,
  modifier             text NOT NULL DEFAULT '',
  short_desc           text NOT NULL,
  status_code          text NOT NULL,             -- only A, R and T are priced by RVUs
  work_rvu             numeric(9,2) NOT NULL,
  non_fac_pe_rvu       numeric(9,2) NOT NULL,
  fac_pe_rvu           numeric(9,2) NOT NULL,
  mp_rvu               numeric(9,2) NOT NULL,
  non_fac_na           boolean NOT NULL DEFAULT false,
  fac_na               boolean NOT NULL DEFAULT false,
  bilat_ind            text NOT NULL DEFAULT '',
  global_days          text NOT NULL DEFAULT '',
  mult_ind             text NOT NULL DEFAULT '',  -- which same-day reduction rule applies
  conversion_factor    numeric(9,4) NOT NULL,
  qp_conversion_factor numeric(9,4),              -- null: no separate QP rate
  opps_non_fac_pe_rvu  numeric(9,2),              -- imaging cap inputs
  opps_fac_pe_rvu      numeric(9,2),
  opps_mp_rvu          numeric(9,2),
  qp_opps_non_fac_pe_rvu numeric(9,2),            -- same, for the QP rate
  qp_opps_fac_pe_rvu     numeric(9,2),
  qp_opps_mp_rvu         numeric(9,2),
  effective_quarter    text NOT NULL,
  PRIMARY KEY (source_version, hcpcs_code, modifier)
);

CREATE TABLE IF NOT EXISTS pfs_gpci (
  source_version text NOT NULL REFERENCES pfs_release ON DELETE CASCADE,
  carrier        text NOT NULL,
  locality       text NOT NULL,
  state          text NOT NULL,
  locality_name  text NOT NULL,
  work_gpci      numeric(6,3) NOT NULL,           -- as published, before any floor
  pe_gpci        numeric(6,3) NOT NULL,
  mp_gpci        numeric(6,3) NOT NULL,
  PRIMARY KEY (source_version, carrier, locality)
);

CREATE TABLE IF NOT EXISTS zip_locality (
  zip      text NOT NULL,
  carrier  text NOT NULL,
  locality text NOT NULL,
  state    text NOT NULL,
  needs_plus4 boolean NOT NULL DEFAULT false,     -- CMS needs the full ZIP+4 to be certain
  PRIMARY KEY (zip, carrier, locality)
);

-- National totals. CMS hides small counts, so the hidden part is tracked
-- separately and is never treated as zero.
CREATE TABLE IF NOT EXISTS psps_summary (
  hcpcs_code            text NOT NULL,
  modifier              text NOT NULL DEFAULT '',
  provider_specialty_cd text NOT NULL,
  data_year             smallint NOT NULL,
  submitted_service_cnt bigint NOT NULL,          -- visible counts only
  denied_services_cnt   bigint NOT NULL,          -- visible counts only
  denied_hidden_max     bigint NOT NULL,          -- most that hidden denials could add
  hidden_volume_rows    integer NOT NULL,         -- source rows whose volume is hidden
  nch_payment_amt       numeric(16,2) NOT NULL,
  PRIMARY KEY (hcpcs_code, modifier, provider_specialty_cd, data_year)
);

-- How individual clinicians use each code: 10th, 50th and 90th percentiles
-- among those with the code on file. state is '' for the whole country.
CREATE TABLE IF NOT EXISTS coding_peer (
  profession     text NOT NULL,                   -- an id from lib/coding/professions.ts
  state          text NOT NULL,
  hcpcs_code     text NOT NULL,
  billers        integer NOT NULL,
  peers          integer NOT NULL,
  services       bigint NOT NULL,
  total_services bigint NOT NULL,
  share_p10 real NOT NULL, share_p50 real NOT NULL, share_p90 real NOT NULL,
  per_day_p10 real NOT NULL, per_day_p50 real NOT NULL, per_day_p90 real NOT NULL,
  PRIMARY KEY (profession, state, hcpcs_code)
);

-- Who billed each code, one row per profession, state and code. Position n in
-- each list is the same clinician. This is far smaller than a row per clinician.
CREATE TABLE IF NOT EXISTS coding_use (
  profession text NOT NULL,
  state      text NOT NULL,
  hcpcs_code text NOT NULL,
  npis       bigint[] NOT NULL,
  services   real[] NOT NULL,
  days       real[] NOT NULL,                     -- patient days
  PRIMARY KEY (profession, state, hcpcs_code)
);

-- Each clinician's services for all codes together, laid out the same way.
CREATE TABLE IF NOT EXISTS coding_total (
  profession text NOT NULL,
  state      text NOT NULL,
  npis       bigint[] NOT NULL,
  services   real[] NOT NULL,
  PRIMARY KEY (profession, state)
);

-- Groups that allied health clinicians assigned their billing to.
CREATE TABLE IF NOT EXISTS practice (
  pac_id bigint PRIMARY KEY,                      -- CMS's id for the business
  name   text NOT NULL,
  states text[] NOT NULL,
  npis   text[] NOT NULL,                         -- Type 2 NPIs; empty when CMS no longer lists the enrollment
  city   text NOT NULL DEFAULT '',                -- where most of its linked clinicians bill
  specialty text NOT NULL DEFAULT ''              -- what over half of its physicians do, when we cover it
);
ALTER TABLE practice ADD COLUMN IF NOT EXISTS specialty text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS practice_clinician (
  npi    bigint NOT NULL,
  pac_id bigint NOT NULL REFERENCES practice ON DELETE CASCADE,
  sole   boolean NOT NULL,                        -- all of their billing can be counted for this group
  basis  smallint NOT NULL DEFAULT 2024,          -- year of the record behind the link
  PRIMARY KEY (npi, pac_id)
);
CREATE INDEX IF NOT EXISTS practice_clinician_pac ON practice_clinician (pac_id);

-- Billers with no group on file, so the practice finder can name them.
CREATE TABLE IF NOT EXISTS coding_solo (
  npi          bigint PRIMARY KEY,
  name         text NOT NULL,
  city         text NOT NULL,
  organization boolean NOT NULL
);

-- Outpatient practices registered since 2025, or seen adding a location. Rebuilt on every registry run.
CREATE TABLE IF NOT EXISTS prospect_org (
  npi            bigint PRIMARY KEY,
  name           text NOT NULL,
  dba            text NOT NULL,
  specialty      text NOT NULL,
  street         text NOT NULL,
  city           text NOT NULL,
  state          text NOT NULL,
  zip            text NOT NULL,
  phone          text NOT NULL,
  official       text NOT NULL,                   -- the person who answers for the registration
  title          text NOT NULL,
  official_phone text NOT NULL,
  enumerated     date,
  kind           text NOT NULL,                   -- new, expanding, paperwork, larger
  reason         text NOT NULL,
  nearby         integer NOT NULL                 -- clinicians of the same specialty registered at this street address
);
CREATE INDEX IF NOT EXISTS prospect_org_state ON prospect_org (state, enumerated DESC);
-- Locations added since tracking began. Kept across runs.
CREATE TABLE IF NOT EXISTS prospect_location (
  npi        bigint NOT NULL,
  street     text NOT NULL,
  city       text NOT NULL,
  state      text NOT NULL,
  zip        text NOT NULL,
  phone      text NOT NULL,
  first_seen date NOT NULL,
  PRIMARY KEY (npi, street, zip)
);
-- Established practices, one row per owner. Rebuilt on every registry run.
CREATE TABLE IF NOT EXISTS established_owner (
  id             bigint PRIMARY KEY,              -- the lowest pac_id among the owner's groups
  name           text NOT NULL,
  dba            text NOT NULL,
  type           text NOT NULL,                   -- therapy, physician, hospital, other
  specialty      text NOT NULL,                   -- the most common one
  specialties    text[] NOT NULL,
  mix            jsonb NOT NULL,                  -- clinicians by specialty
  clinicians     integer NOT NULL,                -- tied to the owner by CMS, in the specialties we load
  placed         integer NOT NULL,                -- of those, how many bill only there
  services       bigint NOT NULL,                 -- 2024 Medicare services of the placed clinicians
  offices        integer NOT NULL,
  offices_possible integer NOT NULL DEFAULT 0,    -- addresses that may be offices too
  entities       integer NOT NULL,                -- separate Medicare billing groups
  states         text[] NOT NULL,
  cities         text[] NOT NULL,
  street text NOT NULL, city text NOT NULL, state text NOT NULL, zip text NOT NULL, phone text NOT NULL,
  official text NOT NULL, title text NOT NULL, official_phone text NOT NULL,
  since          integer,                         -- year of the earliest registration
  customer       text NOT NULL,                   -- a customer Athelas names that this matches, or ''
  fit            text[] NOT NULL,                 -- signals met, for sorting
  pacs           bigint[] NOT NULL
);
ALTER TABLE established_owner ADD COLUMN IF NOT EXISTS offices_possible integer NOT NULL DEFAULT 0;
-- Clinicians first registered in the last 180 days: "npi date" under the owner's phone, and how many share only its address.
ALTER TABLE established_owner ADD COLUMN IF NOT EXISTS joined text[] NOT NULL DEFAULT '{}', ADD COLUMN IF NOT EXISTS joined_possible integer NOT NULL DEFAULT 0;
-- Clinicians whose NPI is under 180 days old. No name, street or phone: many register a home address.
CREATE TABLE IF NOT EXISTS recent_clinician (
  npi          bigint PRIMARY KEY,
  specialty    text NOT NULL,
  city         text NOT NULL,
  state        text NOT NULL,
  enumerated   date NOT NULL,
  practice     text NOT NULL,                     -- the one practice with the same phone or address, or ''
  practice_npi bigint,
  owner_id     bigint,                            -- its row in established_owner, when it has one
  sure         boolean NOT NULL,                  -- matched by phone, not just address
  institution  boolean NOT NULL DEFAULT false     -- the practice is a hospital, nursing home or similar
);
ALTER TABLE recent_clinician ADD COLUMN IF NOT EXISTS institution boolean NOT NULL DEFAULT false;
-- Every extra location on the last run, to spot the next change.
CREATE TABLE IF NOT EXISTS org_location (npi bigint PRIMARY KEY, keys text[] NOT NULL);

CREATE TABLE IF NOT EXISTS sync_metadata (
  dataset_name    text PRIMARY KEY,
  source_version  text,
  active_cms_uuid text,
  source_url      text,
  row_count       integer,
  last_checked_at timestamptz,
  last_updated_at timestamptz,
  loader_rev      integer NOT NULL DEFAULT 1       -- a newer loader reloads the data
);

-- Upgrades for databases created by an earlier version.
ALTER TABLE pfs_release DROP COLUMN IF EXISTS cf_multiplier, DROP COLUMN IF EXISTS qp_cf_multiplier;
ALTER TABLE pfs_release ADD COLUMN IF NOT EXISTS compare_year smallint, ADD COLUMN IF NOT EXISTS early_cf numeric(9,4);
ALTER TABLE pfs_rvu
  ADD COLUMN IF NOT EXISTS mult_ind text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS qp_opps_non_fac_pe_rvu numeric(9,2),
  ADD COLUMN IF NOT EXISTS qp_opps_fac_pe_rvu numeric(9,2),
  ADD COLUMN IF NOT EXISTS qp_opps_mp_rvu numeric(9,2);
ALTER TABLE zip_locality ADD COLUMN IF NOT EXISTS needs_plus4 boolean NOT NULL DEFAULT false;
ALTER TABLE sync_metadata ADD COLUMN IF NOT EXISTS loader_rev integer NOT NULL DEFAULT 1;
ALTER TABLE practice ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT '';
ALTER TABLE practice_clinician ADD COLUMN IF NOT EXISTS basis smallint NOT NULL DEFAULT 2024;
-- The size of the owner behind a prospect, across every linked registration.
ALTER TABLE prospect_org ADD COLUMN IF NOT EXISTS owner_clinicians integer NOT NULL DEFAULT 0;
ALTER TABLE prospect_org ADD COLUMN IF NOT EXISTS owner_sites integer NOT NULL DEFAULT 0;
ALTER TABLE prospect_org ADD COLUMN IF NOT EXISTS medicare integer;                      -- null: not in our Medicare data
ALTER TABLE prospect_org ADD COLUMN IF NOT EXISTS possible integer NOT NULL DEFAULT 0;   -- weak matches, not counted
ALTER TABLE prospect_org ADD COLUMN IF NOT EXISTS size integer;                          -- null: unknown
DELETE FROM sync_metadata WHERE dataset_name = 'Allied health coding ranges'; -- renamed when physicians were added
