/**
 * Compares what the site would show with the prices CMS publishes for every
 * code in every locality ("carrier files"). Reads the database, changes nothing.
 *
 * CMS publishes these files each January, so a later quarter's RVU file will
 * differ for the few codes CMS revised in between.
 */
import { unzipSync, strFromU8 } from "fflate";
import { Client } from "pg";
import { secureUrl } from "../lib/connection";
import { priceCode, type PriceableRvu } from "../lib/pfs/price";

const FILES = [
  { label: "2026 standard", release: "RVU26D", url: "https://www.cms.gov/files/zip/cy2026-carrier-files-nonqp-updated-12-29-2025.zip" },
  { label: "2026 QP", release: "RVU26D", url: "https://www.cms.gov/files/zip/cy2026-carrier-files-qp-updated-12-29-2025.zip" },
  { label: "2027", release: "RVU27A", url: "https://www.cms.gov/files/zip/cy2027-carrier-files-posted-12-17-2026.zip" },
];
const cents = (s: string) => Math.round(+s * 100);

interface Tally { rows: number; checked: number; exact: number; near: number; bad: Map<string, string> }
const empty = (): Tally => ({ rows: 0, checked: 0, exact: 0, near: 0, bad: new Map() });

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error("Set DATABASE_URL_UNPOOLED first (see .env.example)");
  const db = new Client({ connectionString: secureUrl(url) });
  await db.connect();
  for (const f of FILES) {
    const res = await fetch(f.url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; open-medicare-explorer)" } });
    if (!res.ok) throw new Error(`${f.label}: CMS answered ${res.status}`);
    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()), { filter: (x) => /\.(txt|csv)$/i.test(x.name) });

    const rvu = new Map((await db.query("SELECT * FROM pfs_rvu WHERE source_version = $1", [f.release])).rows.map((r) => [`${r.hcpcs_code}|${r.modifier}`, r as PriceableRvu]));
    const gpci = new Map((await db.query("SELECT * FROM pfs_gpci WHERE source_version = $1", [f.release])).rows.map((g) => [`${g.carrier}|${g.locality}`, g]));
    const workFloor: string | null = (await db.query("SELECT work_gpci_floor::text f FROM pfs_release WHERE source_version = $1", [f.release])).rows[0].f;

    // Fields: year, carrier, locality, code, modifier, office fee, facility fee, filler, PC/TC, status, multiple
    // surgery, two therapy amounts, cap indicator, capped office fee, capped facility fee, then (2027 on) a QP marker.
    // Rows are grouped by that marker and tried at both rates, so the log shows which marker means which rate.
    const groups = new Map<string, { standard: Tally; qp: Tally }>();
    const places = new Set<string>(), unknown = new Set<string>();
    let sample = "";
    for (const bytes of Object.values(zip)) {
      for (const line of strFromU8(bytes, true).split(/\r?\n/)) {
        if (!/^"?20\d\d/.test(line)) continue;
        const r = line.replace(/^"|"$/g, "").split(/"?,"?/).map((x) => x.trim());
        sample ||= line;
        const place = `${r[1].padStart(5, "0")}|${r[2].padStart(2, "0")}`, key = `${r[3]}|${r[4]}`;
        const g = gpci.get(place), code = rvu.get(key);
        if (!g) { unknown.add(place); continue; }
        if (!code) { unknown.add(key); continue; }
        places.add(place);
        const marker = r.slice(16).join("/");
        let group = groups.get(marker);
        if (!group) groups.set(marker, (group = { standard: empty(), qp: empty() }));
        for (const [qp, t] of [[false, group.standard], [true, group.qp]] as const) {
          t.rows++;
          for (const facility of [false, true]) {
            const fee = cents(r[facility ? 6 : 5]), cap = cents(r[facility ? 15 : 14]);
            const theirs = cap > 0 ? Math.min(fee, cap) : fee;
            if (!theirs) continue;
            const { payment } = priceCode(code, { facility, qp, workFloor, place: g });
            const off = payment ? Math.abs(cents(payment.allowed) - theirs) : Infinity;
            t.checked++;
            if (off === 0) t.exact++;
            if (off <= 1) t.near++;
            else if (!t.bad.has(key)) t.bad.set(key, `${key} at ${place} ${facility ? "facility" : "office"}: ours ${payment?.allowed ?? "no price"}, CMS ${theirs / 100}`);
          }
        }
      }
    }
    console.log(`[verify] ${f.label} sample row: ${sample}`);
    console.log(`[verify] ${f.label}: ${Object.keys(zip).length} files, ${places.size} of ${gpci.size} localities, unknown: ${[...unknown].slice(0, 10).join(", ") || "none"}`);
    for (const [marker, g] of groups) {
      const [rate, t] = g.qp.exact > g.standard.exact ? ["QP", g.qp] : ["standard", g.standard];
      console.log(`[verify] ${f.label}, marker "${marker}", ${rate} rate: ${t.checked} prices, ${t.exact} exact, ${t.near} within 1 cent, ${t.bad.size} codes differ`);
      if (t.bad.size) console.log(`[verify]   ${[...t.bad.values()].slice(0, 30).join("; ")}`);
    }
  }
  await db.end();
}
main().catch((e) => { console.error("[verify]", e); process.exitCode = 1; });
