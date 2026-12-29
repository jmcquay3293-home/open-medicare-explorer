import "server-only";
import { bigQuery, query } from "../db";
import { ADVANCED, PROFESSIONS } from "./professions";
import { SHARES, TEAMS, type CodeSearch } from "./search";
import type { PeerRow } from "./stats";

/** Below this, a state's own range is too thin and the national one is used. */
export const MIN_STATE_PEERS = 50;

export async function getPeers(profession: string, state: string): Promise<PeerRow[]> {
  const rows = await query<Record<string, string | number>>(
    `SELECT state, hcpcs_code, billers, peers, services::float8, total_services::float8, share_p10::float8, share_p50::float8, share_p90::float8,
        per_day_p10::float8, per_day_p50::float8, per_day_p90::float8
     FROM coding_peer WHERE profession = $1 AND state = $2 ORDER BY services DESC, hcpcs_code`, [profession, state]);
  return rows.map((r) => ({
    state: String(r.state), code: String(r.hcpcs_code), billers: +r.billers, peers: +r.peers, services: +r.services, totalServices: +r.total_services,
    share: [+r.share_p10, +r.share_p50, +r.share_p90], perDay: [+r.per_day_p10, +r.per_day_p50, +r.per_day_p90],
  }));
}

/** The state's peers when there are enough of them, otherwise the country's. */
export async function choosePeers(profession: string, state: string, national: boolean): Promise<{ rows: PeerRow[]; state: string }> {
  if (!national && state) {
    const rows = await getPeers(profession, state);
    if (rows.length > 0 && rows[0].peers >= MIN_STATE_PEERS) return { rows, state };
  }
  return { rows: await getPeers(profession, ""), state: "" };
}

export interface Practice { pac_id: string; name: string; city: string; states: string[]; npis: string[]; specialty: string }
export interface PracticeHit extends Practice { clinicians: number; sole: number }

export const getPractice = async (pac: string): Promise<Practice | null> =>
  (await query<Practice>("SELECT pac_id::text, name, city, states, npis, specialty FROM practice WHERE pac_id = $1", [pac]))[0] ?? null;

export const getPracticeClinicians = (pac: string) =>
  query<{ npi: string; sole: boolean; basis: number }>("SELECT npi::text, sole, basis FROM practice_clinician WHERE pac_id = $1 ORDER BY npi", [pac]);

export const getPracticesOf = (npi: string) =>
  query<Practice>("SELECT p.pac_id::text, p.name, p.city, p.states, p.npis, p.specialty FROM practice_clinician c JOIN practice p USING (pac_id) WHERE c.npi = $1 ORDER BY p.name", [npi]);

export interface Biller {
  kind: "practice" | "individual" | "organization"; id: string; name: string; city: string; states: string[]; npis: string[];
  /** Clinicians counted for the practice, and how many of them have a chosen code on file. */
  team: number; clinicians: number;
  services: number; days: number;
  /** The chosen codes' part of all services counted for the practice, drugs left out. */
  share: number;
  /** Linked clinicians with a chosen code whose services could not be placed. They are not in `services`. */
  unclear: number;
  /** The total if every one of those services were this group's: the high end of its range. */
  most: number;
  found: number;
}
export interface CodeTotals { clinicians: number; services: number; unplacedClinicians: number; unplacedServices: number }
export const BILLER_PAGE = 50;
const ORDER: Record<string, string> = { most: "s DESC, most DESC", least: "s, t DESC", high: "s / t DESC, s DESC", low: "s / t, s DESC" };

const USES = `uses AS MATERIALIZED (
  SELECT u.npi, sum(u.s::float8) AS s, sum(u.d::float8) AS d, bit_or(1 << (array_position($1::text[], c.hcpcs_code) - 1)) AS bits
  FROM coding_use c, unnest(c.npis, c.services, c.days) u(npi, s, d)
  WHERE c.hcpcs_code = ANY($1) AND c.profession = ANY($2) AND ($3 = '' OR c.state = $3) GROUP BY u.npi)`;
/** A physician specialty brings its nurse practitioners and PAs along, so a practice's total is whole. */
const scope = (f: CodeSearch) => [f.codes, f.profession ? [f.profession.id, ...ADVANCED.filter((p) => p.of === f.profession!.id).map((p) => p.id)] : PROFESSIONS.map((p) => p.id), f.state];

/** One state is a small part of the table, so Postgres's own plan is best there. */
const wide = (f: CodeSearch) => (f.state ? query : bigQuery);

export const getCodeTotals = async (f: CodeSearch): Promise<CodeTotals> =>
  (await wide(f)<CodeTotals>(
    `WITH ${USES}, placed AS (SELECT u.s, u.npi IN (SELECT npi FROM practice_clinician WHERE sole) OR u.npi IN (SELECT npi FROM coding_solo) AS ok FROM uses u)
     SELECT count(*)::int AS clinicians, coalesce(sum(s), 0) AS services, (count(*) FILTER (WHERE NOT ok))::int AS "unplacedClinicians", coalesce(sum(s) FILTER (WHERE NOT ok), 0) AS "unplacedServices" FROM placed`, scope(f)))[0];

/**
 * Ranks who billed the chosen codes. A clinician's services count toward a group
 * only when the link is certain enough (`sole`). The rest are reported apart,
 * never guessed or split, and a practice needs at least one certain clinician.
 */
export function rankBillers(f: CodeSearch): Promise<Biller[]> {
  const share = SHARES.find((x) => x.id === f.share)!, team = TEAMS.find((x) => x.id === f.team)!;
  return wide(f)<Biller>(
    `WITH ${USES}, totals AS MATERIALIZED (
       SELECT u.npi, sum(u.t::float8) AS t FROM coding_total c, unnest(c.npis, c.services) u(npi, t) WHERE c.profession = ANY($2) AND ($3 = '' OR c.state = $3) GROUP BY u.npi),
     grp AS (
       SELECT l.pac_id, count(*)::int AS team, count(u.s)::int AS clinicians, sum(u.s) AS s, sum(u.d) AS d, bit_or(u.bits) AS bits, sum(t.t) AS t
       FROM totals t JOIN practice_clinician l ON l.npi = t.npi AND l.sole LEFT JOIN uses u ON u.npi = t.npi GROUP BY l.pac_id HAVING count(u.s) > 0),
     loose AS (SELECT l.pac_id, count(*)::int AS n, sum(u.s) AS s FROM uses u JOIN practice_clinician l ON l.npi = u.npi AND NOT l.sole GROUP BY l.pac_id),
     ranked AS (
       SELECT true AS practice, g.pac_id AS id, g.team, g.clinicians, g.s, g.d, g.bits, g.t, coalesce(x.n, 0) AS unclear, g.s + coalesce(x.s, 0) AS most FROM grp g LEFT JOIN loose x USING (pac_id)
       UNION ALL SELECT false, u.npi, 1, 1, u.s, u.d, u.bits, t.t, 0, u.s FROM uses u JOIN coding_solo o USING (npi) JOIN totals t USING (npi)),
     page AS (
       SELECT *, count(*) OVER ()::int AS found, row_number() OVER (ORDER BY ${ORDER[f.sort]}, id) AS place FROM ranked
       WHERE ($4 OR bits = $5) AND s >= t * $6::float8 AND team BETWEEN $7 AND $8 ORDER BY place LIMIT ${BILLER_PAGE} OFFSET $9)
     SELECT CASE WHEN r.practice THEN 'practice' WHEN o.organization THEN 'organization' ELSE 'individual' END AS kind, r.id::text, coalesce(p.name, o.name) AS name, coalesce(p.city, o.city) AS city,
       coalesce(p.states, '{}') AS states, coalesce(p.npis, ARRAY[r.id::text]) AS npis, r.team, r.clinicians, r.s AS services, r.d AS days, r.s / r.t AS share, r.unclear, r.most, r.found
     FROM page r LEFT JOIN practice p ON r.practice AND p.pac_id = r.id LEFT JOIN coding_solo o ON NOT r.practice AND o.npi = r.id ORDER BY r.place`,
    [...scope(f), f.match === "any", (1 << f.codes.length) - 1, share.min, team.min, team.max, (f.page - 1) * BILLER_PAGE]);
}

export const PRACTICE_LIMIT = 50;
export async function searchPractices(q: string): Promise<{ hits: PracticeHit[]; more: boolean }> {
  const npi = /^\d{10}$/.test(q);
  const hits = await query<PracticeHit>(
    `SELECT p.pac_id::text, p.name, p.city, p.states, p.npis, p.specialty, count(*)::int AS clinicians, count(*) FILTER (WHERE c.sole)::int AS sole
     FROM practice p JOIN practice_clinician c USING (pac_id)
     WHERE ${npi ? "$1 = ANY(p.npis)" : "p.name ILIKE $1"} GROUP BY p.pac_id ORDER BY sole DESC, p.name LIMIT ${PRACTICE_LIMIT + 1}`,
    [npi ? q : `%${q.replace(/[\\%_]/g, "\\$&")}%`]);
  return { hits: hits.slice(0, PRACTICE_LIMIT), more: hits.length > PRACTICE_LIMIT };
}

export const getDescriptions = async (codes: string[]): Promise<Map<string, string>> =>
  new Map((await query<{ hcpcs_code: string; short_desc: string }>(
    "SELECT DISTINCT ON (hcpcs_code) hcpcs_code, short_desc FROM pfs_rvu WHERE hcpcs_code = ANY($1) ORDER BY hcpcs_code, source_version DESC, modifier", [codes]))
    .map((r) => [r.hcpcs_code, r.short_desc]));
