/**
 * Compares what the site would show with the prices CMS publishes for every
 * code in every locality ("carrier files"). Reads the database, changes nothing.
 */
import { unzipSync, strFromU8 } from "fflate";
import { parse } from "csv-parse/sync";
import { Client } from "pg";
import { secureUrl } from "../lib/connection";
import { priceCode, type PriceableRvu } from "../lib/pfs/price";

const FILES = [
  { label: "2026 standard", release: "RVU26D", qp: false, url: "https://www.cms.gov/files/zip/cy2026-carrier-files-nonqp-updated-12-29-2025.zip" },
  { label: "2026 QP", release: "RVU26D", qp: true, url: "https://www.cms.gov/files/zip/cy2026-carrier-files-qp-updated-12-29-2025.zip" },
];
const cents = (s: string) => Math.round(+s.replace(/,/g, "") * 100);

async function main() {
  const db = new Client({ connectionString: secureUrl(process.env.DATABASE_URL_UNPOOLED ?? "") });
  await db.connect();
  for (const f of FILES) {
    const res = await fetch(f.url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; open-medicare-explorer)" } });
    if (!res.ok) { console.error(`[verify] ${f.label}: CMS answered ${res.status}`); process.exitCode = 1; continue; }
    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
    console.log(`[verify] ${f.label} contains ${Object.entries(zip).map(([n, b]) => `${n} (${b.length})`).join(", ")}`);
    const name = Object.keys(zip).filter((n) => /\.(txt|csv)$/i.test(n)).sort((a, b) => zip[b].length - zip[a].length)[0];
    const text = strFromU8(zip[name], true);
    console.log(`[verify] sample: ${JSON.stringify(text.slice(0, 420))} ... ${JSON.stringify(text.slice(-300))}`);

    const rvu = new Map((await db.query("SELECT * FROM pfs_rvu WHERE source_version = $1", [f.release])).rows.map((r) => [`${r.hcpcs_code}|${r.modifier}`, r as PriceableRvu]));
    const gpci = new Map((await db.query("SELECT * FROM pfs_gpci WHERE source_version = $1", [f.release])).rows.map((g) => [`${g.carrier}|${g.locality}`, g]));
    const floor: string | null = (await db.query("SELECT work_gpci_floor::text f FROM pfs_release WHERE source_version = $1", [f.release])).rows[0].f;
    let checked = 0, exact = 0, near = 0, noCode = 0, noPlace = 0;
    const bad = new Map<string, string>();
    // Year, carrier, locality, code, modifier, office fee, facility fee, filler, PC/TC, status,
    // multiple surgery, two therapy amounts, cap indicator, capped office fee, capped facility fee
    for (const r of parse(text, { relax_column_count: true, relax_quotes: true, skip_empty_lines: true }) as string[][]) {
      if (!/^\d{4}$/.test(r[0]?.trim() ?? "") || r.length < 10) continue;
      const g = gpci.get(`${r[1].trim().padStart(5, "0")}|${r[2].trim().padStart(2, "0")}`);
      const key = `${r[3].trim()}|${r[4].trim()}`;
      const code = rvu.get(key);
      if (!g) { noPlace++; continue; }
      if (!code) { noCode++; continue; }
      for (const facility of [false, true]) {
        const fee = cents(r[facility ? 6 : 5]), cap = cents(r[facility ? 15 : 14] ?? "0");
        const theirs = cap > 0 ? Math.min(fee, cap) : fee;
        if (!theirs) continue;
        const price = priceCode(code, { facility, qp: f.qp, workFloor: floor, place: g });
        const ours = price.payment ? cents(price.payment.allowed) : -1;
        checked++;
        if (ours === theirs) exact++;
        if (Math.abs(ours - theirs) <= 1) near++;
        else if (!bad.has(key)) bad.set(key, `${key} ${r[1]}/${r[2]} ${facility ? "facility" : "office"} ours ${ours / 100} CMS ${theirs / 100}`);
      }
    }
    console.log(`[verify] ${f.label}: ${checked} prices compared, ${exact} exact, ${near} within 1 cent, ${bad.size} codes differ, ${noCode} rows with codes we lack, ${noPlace} rows with unknown localities`);
    console.log(`[verify] ${f.label} differences: ${[...bad.values()].slice(0, 40).join("; ")}`);
  }
  await db.end();
}
main().catch((e) => { console.error("[verify]", e); process.exitCode = 1; });
