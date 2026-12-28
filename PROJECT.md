# PROJECT.md — Open-Source Medicare Coding & Fee Schedule Explorer

## Role & Workflow Rules
You are my lead full-stack engineer. I am steering product architecture and design while you write, organize, and maintain all code cleanly.
- Explain steps in plain English without unnecessary jargon.
- Give me exact terminal commands or Vercel/GitHub dashboard clicks whenever manual setup is needed.
- Build strictly **one phase at a time** and wait for my confirmation after I verify each live Vercel deployment before moving to the next phase.

---

## 1. Tech Stack & Security Hygiene (Already Provisioned)
- **Repository:** Public GitHub repo `open-medicare-explorer` (`MIT` License) — unlocks unlimited free GitHub Actions minutes and public formula transparency.
- **Secret Hygiene:** Keep `.env` and `.env*.local` strictly ignored in `.gitignore`. Never hardcode secrets or database URLs in committed files. Maintain a safe `.env.example` template (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, plus optional Phase 3/4 keys).
- **Hosting:** Vercel (Free Hobby tier, auto-deploying from `main`).
- **Database:** Neon Serverless Postgres (1 GB tier, connected via Vercel integration using `DATABASE_URL` for pooled app queries and `DATABASE_URL_UNPOOLED` for schema migrations/seed scripts). Use **Neon exclusively**—ignore any older Supabase integration on my Vercel account. Neon Production branch is `main` and auto-deletion of obsolete preview branches is enabled.
- **Framework:** Next.js (App Router, TypeScript, Tailwind CSS, `shadcn/ui`).
- **AI SDK:** Vercel AI SDK (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai`) supporting **both** Anthropic Claude and OpenAI models.

### Required Legal & Compliance Disclaimers (Display in App Footer & Methodology Page)
1. Informational and research purposes only—not medical, coding, billing, or legal advice.
2. Uses public domain CMS datasets and Medicare short descriptors only (no copyrighted AMA CPT long descriptions).

---

## 2. Four-Source CMS Data Architecture (Lean Neon + Live REST APIs)
Keep total Neon database usage well under **150 MB** (out of our 1 GB allowance) by splitting the 4 datasets into **Lean Neon Tables** vs. **Live Keyless REST APIs**:

### A. Stored in Neon Postgres (Fast Reference & Benchmark Tables)
1. **`pfs_rvu` & `pfs_gpci` (Medicare Physician Fee Schedule):**
   - Parsed from CMS quarterly PFS Relative Value ZIP files (`PPRRVU` and `GPCI` CSVs).
   - Columns: `hcpcs_code`, `modifier`, `short_desc`, `work_rvu`, `non_fac_pe_rvu`, `fac_pe_rvu`, `mp_rvu`, `conversion_factor`, `effective_quarter`, plus locality GPCIs (`carrier`, `locality`, `locality_name`, `work_gpci`, `pe_gpci`, `mp_gpci`).
   - **Deterministic Payment Formula** (implement as a strict TypeScript utility—never let the AI guess math):
     `Allowed_Amount = ((Work_RVU * Work_GPCI) + (PE_RVU * PE_GPCI) + (MP_RVU * MP_GPCI)) * Conversion_Factor`
     *(Use `fac_pe_rvu` for Facility POS and `non_fac_pe_rvu` for Non-Facility/Office POS).*
2. **`psps_summary` (Physician/Supplier Procedure Summary):**
   - Annual summary rows keyed by `hcpcs_code`, `modifier`, `provider_specialty_cd`, `submitted_service_cnt`, `denied_services_cnt`, `nch_payment_amt`, and `data_year`.
   - **Denial Rate Formula:** `denied_services_cnt / submitted_service_cnt`.
3. **`sync_metadata`:**
   - Tracks `dataset_name`, `last_checked_at`, `last_updated_at`, `source_version` (e.g., `RVU26D`, `NPPES_V2_122126`), and `active_cms_uuid`.

### B. Queried Live via Free Keyless REST APIs (Zero Neon Storage Used)
1. **NPPES NPI Registry API v2.1 (`https://npiregistry.cms.hhs.gov/api/?version=2.1`):**
   - Query live by `number` (10-digit NPI) or `first_name`/`last_name`/`organization_name` + `state`.
   - Return active/deactivated status, primary & secondary taxonomies, practice locations, and parent organization details (handle V.2 extended character lengths).
2. **CMS Medicare Physician & Other Practitioners API (`data.cms.gov`):**
   - Query live via `https://data.cms.gov/data-api/v1/dataset/{active_uuid}/data?filter[Rndrng_NPI]={NPI}` (or filter by `HCPCS_Cd` + `Rndrng_Prvdr_State_Abrvtn`).
   - Read `{active_uuid}` dynamically from Neon's `sync_metadata` table so annual CMS UUID rotations never break the app.
   - Respect CMS row suppression indicators (`<= 10` beneficiaries masked) and never treat suppressed nulls as zero.

---

## 3. Core User Experience & Pages
1. **CPT / HCPCS Fee & Denial Calculator (Home / Tab 1):**
   - Search by 5-digit CPT/HCPCS code, optional modifier (`26`, `TC`, `50`, etc.), Place of Service (Office vs. Facility), and Medicare Locality/ZIP.
   - Shows exact RVU breakdown, GPCI math, 100% Allowed Amount, 80% Medicare payment, and national PSPS volume & denial rate.
2. **Provider Audit — NPI Lookup (Tab 2):**
   - Search by 10-digit NPI or doctor/organization name.
   - Displays live NPPES profile + their Medicare Part B utilization table.
   - Side-by-side math reconciliation: compares the provider's `Avg_Sbmtd_Chrg` vs. `Avg_Mdcr_Alowd_Amt` vs. **Calculated PFS Allowed Amount** (for their Locality & Place of Service) vs. **National PSPS Denial Rate**.
3. **Methodology, Data Freshness & Support (Tab 3):**
   - Displays live timestamps from `sync_metadata` showing the exact release vintage of all 4 datasets, explains the Medicare payment formula transparently, and features a **"Support on Patreon"** card.

---

## 4. AI Analyst: BYOK (Bring Your Own Key) + Patreon Supporter Tier
- Build a slide-over **"Ask AI Analyst"** drawer that automatically receives the structured JSON data currently visible on the user's screen, plus Vercel AI SDK tools to query Neon and live CMS/NPPES APIs.
- **BYOK (Free for Everyone):**
  - Include an "AI Settings" modal where visitors choose **Anthropic (Claude)** or **OpenAI (ChatGPT)** and paste their personal API key.
  - Store the key **strictly in browser `localStorage`**—never save user API keys in Neon. Send the key over HTTPS per request to `/api/chat`, use it in memory for that single completion, and discard it.
- **Patreon Supporter Tier:**
  - Include a Patreon support link/banner in the header and Methodology page.
  - Structure `/api/chat` cleanly so Phase 4 can plug in Patreon OAuth (`PATREON_CLIENT_ID`, `PATREON_CLIENT_SECRET` stored in Vercel Environment Variables) to unlock our hosted `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` for active patrons.

---

## 5. Automated Weekly/Quarterly Sync Pipeline (GitHub Actions + Python)
Create `/scripts/sync_cms_data.py` and `.github/workflows/cms-sync.yml` running every Tuesday at 06:00 UTC (using `DATABASE_URL_UNPOOLED` stored in GitHub Repo Actions Secrets):
1. **NPPES V.2 Watcher:** Checks `https://download.cms.gov/nppes/NPI_Files.html` for the latest V.2 Weekly/Monthly release date and updates `sync_metadata`.
2. **PFS Quarterly Watcher:** Checks `https://www.cms.gov/medicare/payment/fee-schedules/physician/pfs-relative-value-files` for new `RVU` ZIP releases, downloads/parses `PPRRVU` and `GPCI` CSVs, and upserts into Neon `pfs_rvu` and `pfs_gpci`.
3. **`data.cms.gov` Annual Catalog Watcher:** Polls `https://data.cms.gov/data.json` (DCAT-US v3.0) for the latest `Medicare Physician & Other Practitioners` and `PSPS` dataset series UUIDs and `modified` timestamps, updating `sync_metadata` and `psps_summary` automatically.

---

## Build Roadmap (Execute One Phase at a Time)
- **Phase 1 (Start Here):** Initialize the Next.js + Tailwind + `shadcn/ui` app structure, `MIT` `LICENSE`, `.env.example`, `/api/health` DB connectivity check, Neon Postgres schema (`db/schema.sql`) + seed script using `DATABASE_URL_UNPOOLED`, deterministic PFS math utility, and the working **CPT Fee & Denial Calculator** UI.
- **Phase 2:** Build live **NPPES v2.1** and **`data.cms.gov`** API clients and the **Provider Audit (NPI Lookup)** tab with 4-source reconciliation.
- **Phase 3:** Build the **Ask AI Analyst** drawer using Vercel AI SDK + **BYOK (`localStorage`)** supporting both Claude and OpenAI keys.
- **Phase 4:** Build `/scripts/sync_cms_data.py`, `.github/workflows/cms-sync.yml`, and Patreon OAuth + donation components.

---

*This is for informational purposes only. For medical advice or diagnosis, consult a professional. AI responses may include mistakes.*
