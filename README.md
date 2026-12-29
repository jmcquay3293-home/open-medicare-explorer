# Open Medicare Explorer

Look up what Medicare pays for a CPT or HCPCS code, see every step of the math, and check how often Medicare denies it nationally. The plan and roadmap are in [PROJECT.md](PROJECT.md).

**Status:** Phases 1 and 2, plus coding patterns: the fee and denial calculator, the provider lookup, and how therapists, outpatient physicians and their practices code compared with peers. The prospects page lists newly registered and growing practices from the NPI registry, and established practices grouped by owner.

## Run it on your computer

1. Install [Node.js](https://nodejs.org) 26.
2. Copy `.env.example` to `.env.local` and fill in both database URLs from Neon.
3. Run:

```bash
npm install
npm run db:setup   # creates the tables and downloads the CMS files
npm run dev        # opens at http://localhost:3000
```

`npm test` checks the payment math and the CMS file parsers. `npm run verify:prices` compares the loaded data with the prices CMS publishes for every code and locality.

## How it fits together

| Path | What it does |
| --- | --- |
| `lib/pfs/payment.ts` | The payment formula, in exact decimal arithmetic |
| `lib/providers/` | Live NPPES and data.cms.gov lookups, and the comparison with the fee schedule |
| `lib/dashboard/` | The home page: new practices and newly registered clinicians by discipline |
| `lib/prospects/` | New and growing practices: reads the NPI registry and sorts registrations into lead types. Groups Medicare practices by owner for the established list |
| `.github/workflows/npi-sync.yml` | Rebuilds that list every Tuesday. Needs the repository secret `DATABASE_URL_UNPOOLED` |
| `lib/coding/` | Coding patterns: peer ranges, links between clinicians and groups, and the practice ranking |
| `lib/cms/sources.ts` | Which CMS releases are loaded, and the dates they cover |
| `lib/cms/parse.ts` | Reads the CMS files, and stops if the numbers do not add up |
| `db/schema.sql` | Database tables |
| `scripts/db-setup.ts` | Creates tables and loads data. Vercel runs it on every production build and it skips anything already loaded |
| `/api/health` | Shows whether the database is connected and what is loaded |

## License and data

The code is under the [MIT License](LICENSE). That license covers the code only.

CPT copyright 2025, 2026 American Medical Association (AMA). All rights reserved. CPT® is a registered trademark of the AMA. CPT codes, descriptions and other CPT data are the property of the AMA. Nothing here grants any right to use CPT, and anyone who runs their own copy is responsible for getting any license they need. CMS data files contain CPT, so they are never committed here.

This is a personal project, not affiliated with or endorsed by the AMA or CMS.

For information and research only. This is not medical, coding, billing or legal advice.
