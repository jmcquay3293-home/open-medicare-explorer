import "server-only";
import { query } from "../db";
import type { Link, Solo, Use } from "./finder";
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

export interface Practice { pac_id: string; name: string; states: string[]; npis: string[] }
export interface PracticeHit extends Practice { clinicians: number; sole: number }

export const getPractice = async (pac: string): Promise<Practice | null> =>
  (await query<Practice>("SELECT pac_id::text, name, states, npis FROM practice WHERE pac_id = $1", [pac]))[0] ?? null;

export const getPracticeClinicians = (pac: string) =>
  query<{ npi: string; sole: boolean; basis: number }>("SELECT npi::text, sole, basis FROM practice_clinician WHERE pac_id = $1 ORDER BY npi", [pac]);

export const getPracticesOf = (npi: string) =>
  query<Practice>("SELECT p.pac_id::text, p.name, p.states, p.npis FROM practice_clinician c JOIN practice p USING (pac_id) WHERE c.npi = $1 ORDER BY p.name", [npi]);

/** Who billed one code in one state, with their groups. */
export async function getCodeUse(profession: string, state: string, code: string): Promise<{ uses: Use[]; links: Link[]; solos: Solo[] }> {
  const uses = await query<Use>(
    `SELECT u.npi::text, u.services::float8, u.days::float8 FROM coding_use c, unnest(c.npis, c.services, c.days) u(npi, services, days)
     WHERE c.profession = $1 AND c.state = $2 AND c.hcpcs_code = $3`, [profession, state, code]);
  const npis = uses.map((u) => u.npi);
  const [links, solos] = await Promise.all([
    query<Link>("SELECT c.npi::text, c.pac_id::text, c.sole, p.name, p.npis, p.city FROM practice_clinician c JOIN practice p USING (pac_id) WHERE c.npi = ANY($1::bigint[])", [npis]),
    query<Solo>("SELECT npi::text, name, city, organization FROM coding_solo WHERE npi = ANY($1::bigint[])", [npis]),
  ]);
  return { uses, links, solos };
}

export const PRACTICE_LIMIT = 50;
export async function searchPractices(q: string): Promise<{ hits: PracticeHit[]; more: boolean }> {
  const npi = /^\d{10}$/.test(q);
  const hits = await query<PracticeHit>(
    `SELECT p.pac_id::text, p.name, p.states, p.npis, count(*)::int AS clinicians, count(*) FILTER (WHERE c.sole)::int AS sole
     FROM practice p JOIN practice_clinician c USING (pac_id)
     WHERE ${npi ? "$1 = ANY(p.npis)" : "p.name ILIKE $1"} GROUP BY p.pac_id ORDER BY sole DESC, p.name LIMIT ${PRACTICE_LIMIT + 1}`,
    [npi ? q : `%${q.replace(/[\\%_]/g, "\\$&")}%`]);
  return { hits: hits.slice(0, PRACTICE_LIMIT), more: hits.length > PRACTICE_LIMIT };
}

export const getDescriptions = async (codes: string[]): Promise<Map<string, string>> =>
  new Map((await query<{ hcpcs_code: string; short_desc: string }>(
    "SELECT DISTINCT ON (hcpcs_code) hcpcs_code, short_desc FROM pfs_rvu WHERE hcpcs_code = ANY($1) ORDER BY hcpcs_code, source_version DESC, modifier", [codes]))
    .map((r) => [r.hcpcs_code, r.short_desc]));
