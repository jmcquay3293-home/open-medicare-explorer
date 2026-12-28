import { createReadStream } from "node:fs";
import { parse as parseSync } from "csv-parse/sync";
import { parse as parseStream } from "csv-parse";

type Row = string[];
const clean = (s: string | undefined) => (s ?? "").replace(/^\uFEFF/, "").trim();
const readCsv = (text: string): Row[] =>
  parseSync(text, { relax_column_count: true, relax_quotes: true, skip_empty_lines: true, bom: true });

/** Decimal as CMS prints it: blanks become 0, thousands commas go away. */
function decimal(v: string | undefined, what: string): string {
  const s = clean(v).replace(/[$,]/g, "");
  if (s === "") return "0";
  const n = s.startsWith(".") ? `0${s}` : s;
  if (!/^-?\d+(\.\d*)?$/.test(n)) throw new Error(`Expected a number for ${what}, got "${v}"`);
  return n;
}

/**
 * CMS splits column titles over several rows ("NON-FAC" / "PE" / "RVU").
 * This finds the row holding `key` and stacks the text above it.
 */
function stackedHeaders(rows: Row[], isKeyRow: (r: Row) => boolean, what: string) {
  const at = rows.findIndex(isKeyRow);
  if (at < 0) throw new Error(`${what}: header row not found. First rows: ${JSON.stringify(rows.slice(0, 12))}`);
  const width = Math.max(...rows.slice(0, at + 1).map((r) => r.length));
  const heads = Array.from({ length: width }, (_, c) =>
    rows
      .slice(0, at + 1)
      // Title and copyright lines fill only a cell or two; skip them.
      .filter((r) => r.filter((x) => clean(x)).length > 2 || r === rows[at])
      .map((r) => clean(r[c]))
      .filter(Boolean)
      .join(" ")
      .toUpperCase()
      .replace(/\s+/g, " ")
      .replace(/- /g, "-"), // "NON-" over "FACILITY" is one word
  );
  return { heads, body: rows.slice(at + 1) };
}

function column(heads: string[], re: RegExp, what: string): number {
  const hits = heads.flatMap((h, i) => (re.test(h) ? [i] : []));
  if (hits.length !== 1)
    throw new Error(`${what}: expected one column matching ${re}, found ${hits.length}. Columns: ${JSON.stringify(heads)}`);
  return hits[0];
}
function optional(heads: string[], re: RegExp): number {
  return heads.findIndex((h) => re.test(h));
}

export interface RvuRow {
  hcpcs: string; modifier: string; desc: string; status: string;
  work: string; nonFacPe: string; facPe: string; mp: string;
  nonFacNa: boolean; facNa: boolean; bilat: string; globalDays: string; mult: string;
  cf: string; qpCf: string | null;
  opps: OppsRvus | null; qpOpps: OppsRvus | null;
}
/** RVUs that reproduce the hospital outpatient price, for the imaging cap. */
export interface OppsRvus { nonFacPe: string; facPe: string; mp: string }

/** Parses a PPRRVU CSV and proves the RVU parts add up to CMS's own totals. */
export function parseRvu(text: string): { rows: RvuRow[]; headers: string[] } {
  const { heads, body } = stackedHeaders(readCsv(text), (r) => clean(r[0]).toUpperCase() === "HCPCS", "PPRRVU");
  const c = {
    mod: column(heads, /(^| )MOD(IFIER)?$/, "modifier"),
    desc: column(heads, /DESCRIPTION$/, "description"),
    status: column(heads, /STATUS( CODE)?$/, "status"),
    work: column(heads, /WORK RVU$/, "work RVU"),
    nfPe: column(heads, /NON-?FAC(ILITY)? PE RVU$/, "non-facility PE"),
    facPe: column(heads, /^(?!.*NON).*FAC(ILITY)? PE RVU$/, "facility PE"),
    mp: column(heads, /MP RVU$/, "MP RVU"),
    nfTotal: column(heads, /NON-?FAC(ILITY)? TOTAL$/, "non-facility total"),
    facTotal: column(heads, /^(?!.*NON).*FAC(ILITY)? TOTAL$/, "facility total"),
    glob: column(heads, /GLOB(AL)? DAYS$/, "global days"),
    mult: column(heads, /MULT(IPLE)? PROC(EDURE)?$/, "multiple procedure"),
    bilat: column(heads, /BILAT(ERAL)? SURG(ERY)?$/, "bilateral"),
    cf: column(heads, /^(?!.*(QPP|QP |QUALIFYING)).*CONV(ERSION)? FACTOR$/, "conversion factor"),
    qpCf: optional(heads, /(QPP|QP |QUALIFYING).*CONV(ERSION)? FACTOR/),
    nfNa: optional(heads, /NON-?FAC(ILITY)? NA INDICATOR$/),
    facNa: optional(heads, /^(?!.*NON).*FAC(ILITY)? NA INDICATOR$/),
  };
  // Non-facility comes first in every release, but 2026 titles do not say which is which.
  const oppsColumns = (qp: boolean) => {
    const at = (re: RegExp) => heads.flatMap((h, i) => (re.test(h) && h.includes("QPP") === qp ? [i] : []));
    const pe = at(/PE USED FOR OPPS/), mp = at(/MP USED FOR OPPS/);
    if (pe.length === 0 && mp.length === 0) return null;
    if (pe.length !== 2 || mp.length !== 1 || /NON/.test(heads[pe[1]]))
      throw new Error(`PPRRVU: imaging cap columns are not laid out as expected. Columns: ${JSON.stringify(heads)}`);
    return { nonFacPe: pe[0], facPe: pe[1], mp: mp[0] };
  };
  const oppsCols = oppsColumns(false), qpOppsCols = oppsColumns(true);
  const oppsOf = (r: Row, at: typeof oppsCols): OppsRvus | null =>
    at && { nonFacPe: decimal(r[at.nonFacPe], "OPPS PE"), facPe: decimal(r[at.facPe], "OPPS PE"), mp: decimal(r[at.mp], "OPPS MP") };
  const opt = (r: Row, i: number, what: string) => (i < 0 ? null : decimal(r[i], what));
  const rows: RvuRow[] = [];
  const seen = new Set<string>();
  let mismatched = 0;
  for (const r of body) {
    const hcpcs = clean(r[0]).toUpperCase();
    if (!/^[0-9A-Z]{5}$/.test(hcpcs)) continue;
    const modifier = clean(r[c.mod]).toUpperCase();
    const key = `${hcpcs}|${modifier}`;
    if (seen.has(key)) throw new Error(`PPRRVU: ${hcpcs} ${modifier} appears twice. The file layout has changed.`);
    seen.add(key);
    const row: RvuRow = {
      hcpcs, modifier, desc: clean(r[c.desc]), status: clean(r[c.status]).toUpperCase(),
      work: decimal(r[c.work], "work RVU"), nonFacPe: decimal(r[c.nfPe], "non-facility PE"),
      facPe: decimal(r[c.facPe], "facility PE"), mp: decimal(r[c.mp], "MP RVU"),
      nonFacNa: c.nfNa >= 0 && clean(r[c.nfNa]).toUpperCase() === "NA",
      facNa: c.facNa >= 0 && clean(r[c.facNa]).toUpperCase() === "NA",
      bilat: clean(r[c.bilat]), globalDays: clean(r[c.glob]), mult: clean(r[c.mult]),
      cf: decimal(r[c.cf], "conversion factor"), qpCf: opt(r, c.qpCf, "QP conversion factor"),
      opps: oppsOf(r, oppsCols), qpOpps: oppsOf(r, qpOppsCols),
    };
    const off = (pe: string, total: string | undefined) =>
      Math.abs(+row.work + +pe + +row.mp - +decimal(total, "total")) > 0.005;
    if (off(row.nonFacPe, r[c.nfTotal]) || off(row.facPe, r[c.facTotal])) mismatched++;
    rows.push(row);
  }
  if (rows.length === 0) throw new Error("PPRRVU: no procedure rows found");
  if (mismatched > rows.length * 0.001)
    throw new Error(`PPRRVU: ${mismatched} of ${rows.length} rows do not add up to CMS's totals. Columns are probably misread.`);
  return { rows, headers: heads };
}

export interface GpciRow {
  carrier: string; locality: string; state: string; name: string;
  work: string; pe: string; mp: string;
}

export function parseGpci(text: string): { rows: GpciRow[]; headers: string[] } {
  const { heads, body } = stackedHeaders(
    readCsv(text),
    (r) => r.some((x) => /PE GPCI/i.test(x)) && r.some((x) => /LOCALITY/i.test(x)),
    "GPCI",
  );
  const works = heads.flatMap((h, i) => (/(PW|WORK) GPCI/.test(h) ? [i] : []));
  if (works.length === 0) throw new Error(`GPCI: no work column. Columns: ${JSON.stringify(heads)}`);
  // With two work columns, keep the unfloored one; the release row holds the floor.
  const work = works.find((i) => /WITHOUT/.test(heads[i])) ?? works[0];
  const c = {
    carrier: column(heads, /(MAC|CONTRACTOR|CARRIER)/, "carrier"),
    state: column(heads, /STATE$/, "state"),
    num: column(heads, /LOCALITY (NUMBER|NUM|NO\.?|#)/, "locality number"),
    name: column(heads, /LOCALITY NAME/, "locality name"),
    pe: column(heads, /PE GPCI/, "PE GPCI"),
    mp: column(heads, /MP GPCI/, "MP GPCI"),
  };
  const rows: GpciRow[] = [];
  for (const r of body) {
    const carrier = clean(r[c.carrier]);
    if (!/^\d{4,5}$/.test(carrier)) continue; // footnotes
    rows.push({
      carrier: carrier.padStart(5, "0"),
      locality: clean(r[c.num]).padStart(2, "0"),
      state: clean(r[c.state]).toUpperCase(),
      name: clean(r[c.name]).replace(/\*+/g, "").replace(/\s+/g, " ").trim(),
      work: decimal(r[work], "work GPCI"), pe: decimal(r[c.pe], "PE GPCI"), mp: decimal(r[c.mp], "MP GPCI"),
    });
  }
  if (rows.length < 50) throw new Error(`GPCI: only ${rows.length} localities found`);
  return { rows, headers: heads };
}

export interface ZipRow { zip: string; carrier: string; locality: string; state: string; needsPlus4: boolean }

/** ZIP5 fixed-width text: state 1-2, ZIP 3-7, carrier 8-12, locality 13-14, plus-four flag 21. */
export function parseZip5(text: string): ZipRow[] {
  const out = new Map<string, ZipRow>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z]{2})(\d{5})(\d{5})([0-9A-Z]{2})/.exec(line);
    if (m) out.set(m.slice(2, 5).join("|"), { state: m[1], zip: m[2], carrier: m[3], locality: m[4], needsPlus4: line[20] === "1" });
  }
  if (out.size === 0) throw new Error(`ZIP5: no rows matched. First line: ${JSON.stringify(text.slice(0, 120))}`);
  return [...out.values()];
}

export interface PspsAgg {
  hcpcs: string; modifier: string; specialty: string;
  submitted: number; denied: number; deniedHiddenMax: number; hiddenRows: number; paid: number;
}

/** Streams the national PSPS file, adding rows up as it goes. */
export async function aggregatePsps(input: NodeJS.ReadableStream | string) {
  const stream = typeof input === "string" ? createReadStream(input) : input;
  const parser = stream.pipe(parseStream({ bom: true, relax_column_count: true, relax_quotes: true }));
  const groups = new Map<string, PspsAgg>();
  let ix: Record<"h" | "m" | "s" | "sub" | "den" | "pay", number> | null = null;
  let sourceRows = 0;
  const num = (v: string): number | null => {
    const s = clean(v).replace(/,/g, "");
    if (s === "" || s === "*") return null; // hidden by CMS, not zero
    const n = Number(s);
    if (!Number.isFinite(n)) throw new Error(`PSPS: unexpected count "${v}"`);
    return n;
  };
  for await (const r of parser as AsyncIterable<Row>) {
    if (!ix) {
      const heads = r.map((x) => clean(x).toUpperCase());
      const at = (n: string) => column(heads, new RegExp(`^${n}$`), `PSPS ${n}`);
      ix = {
        h: at("HCPCS_CD"), m: at("HCPCS_INITIAL_MODIFIER_CD"), s: at("PROVIDER_SPEC_CD"),
        sub: at("PSPS_SUBMITTED_SERVICE_CNT"), den: at("PSPS_DENIED_SERVICES_CNT"), pay: at("PSPS_NCH_PAYMENT_AMT"),
      };
      continue;
    }
    const hcpcs = clean(r[ix.h]).toUpperCase();
    if (!hcpcs) continue;
    sourceRows++;
    const modifier = clean(r[ix.m]).toUpperCase();
    const specialty = clean(r[ix.s]).toUpperCase();
    const key = `${hcpcs}|${modifier}|${specialty}`;
    let g = groups.get(key);
    if (!g) {
      g = { hcpcs, modifier, specialty, submitted: 0, denied: 0, deniedHiddenMax: 0, hiddenRows: 0, paid: 0 };
      groups.set(key, g);
    }
    g.paid += num(r[ix.pay]) ?? 0;
    const submitted = num(r[ix.sub]);
    if (submitted === null) {
      g.hiddenRows++; // a rate needs both numbers, so this row stays out of it
      continue;
    }
    g.submitted += submitted;
    const denied = num(r[ix.den]);
    if (denied === null) g.deniedHiddenMax += Math.min(10, submitted);
    else g.denied += denied;
  }
  if (sourceRows === 0) throw new Error("PSPS: no rows found");
  return { groups: [...groups.values()], sourceRows };
}

export interface CapRow { hcpcs: string; modifier: string; carrier: string; locality: string; facility: string; nonFacility: string }

/** OPPSCAP: CMS's own finished prices by locality. Used only to check our math. */
export function parseOppsCap(text: string): CapRow[] {
  const { heads, body } = stackedHeaders(readCsv(text), (r) => /^HCPCS/i.test(clean(r[0])), "OPPSCAP");
  const c = {
    mod: column(heads, /^MOD/, "modifier"), carrier: column(heads, /CARRIER|MAC/, "carrier"), loc: column(heads, /LOCALITY/, "locality"),
    fac: column(heads, /^(?!.*(NON|QPP)).*FAC/, "facility price"), non: column(heads, /^(?!.*QPP).*NON.*FAC/, "non-facility price"),
  };
  return body.flatMap((r) => (/^[0-9A-Z]{5}$/i.test(clean(r[0])) ? [{
    hcpcs: clean(r[0]).toUpperCase(), modifier: clean(r[c.mod]).toUpperCase(),
    carrier: clean(r[c.carrier]).padStart(5, "0"), locality: clean(r[c.loc]).padStart(2, "0"),
    facility: decimal(r[c.fac], "facility price"), nonFacility: decimal(r[c.non], "non-facility price"),
  }] : []));
}
