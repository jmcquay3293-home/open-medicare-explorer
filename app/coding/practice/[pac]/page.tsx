import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Alert, Cautions, count, GroupTable, Missing, missingCodes, PeerNote } from "@/components/coding-table";
import { FindBusiness, FindPerson } from "@/components/find";
import { Trend } from "@/components/trend";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { PROVIDER_SOURCE } from "@/lib/cms/sources";
import { npiYears, rowsForNpis, teamYears, type TeamYear } from "@/lib/coding/live";
import { advancedProfession, inText, isAdvanced, professionOf, PROFESSIONS, type Profession } from "@/lib/coding/professions";
import { choosePeers, getDescriptions, getPractice, getPracticeClinicians } from "@/lib/coding/queries";
import type { NamedRow } from "@/lib/coding/rows";
import { codeMix, sameClinicians } from "@/lib/coding/stats";
import { getLiveDataset } from "@/lib/queries";

export const metadata: Metadata = { title: "Practice coding pattern", robots: { index: false } };
const FIRST = 50;
/** Each year needs one request per 100 clinicians, so the biggest groups would keep the reader waiting. */
const TREND_MAX = 400;

export default async function PracticeCoding({ params, searchParams }: PageProps<"/coding/practice/[pac]">) {
  await connection();
  const { pac } = await params, query = await searchParams;
  if (!/^\d{6,12}$/.test(pac)) notFound();
  const down = (what: string) => <div className="space-y-4"><p className="text-sm"><Link href="/coding" className="underline">Coding patterns</Link></p><Alert>{what} is not responding. Please try again in a minute.</Alert></div>;

  let practice, clinicians, live;
  try { [practice, clinicians, live] = await Promise.all([getPractice(pac), getPracticeClinicians(pac), getLiveDataset(PROVIDER_SOURCE.dataset)]); } catch (e) {
    console.error("practice failed", e);
    return down("The database");
  }
  if (!practice || !live) notFound();
  const sole = clinicians.filter((c) => c.sole).map((c) => c.npi), unclear = clinicians.length - sole.length, later = clinicians.filter((c) => c.sole && c.basis !== 2024).length;
  let rows: NamedRow[];
  try { rows = sole.length ? await rowsForNpis(live.uuid, sole) : []; } catch (e) {
    console.error("practice billing failed", e);
    return down("Medicare's billing data");
  }

  // Everyone counted here bills through this group alone, so its specialty is theirs.
  const apps = advancedProfession([practice.specialty]), idOf = (type: string) => (isAdvanced(type) ? apps : professionOf(type))?.id ?? "";
  const people = Map.groupBy(rows, (r) => idOf(r.type));
  const choices = PROFESSIONS.map((p) => ({ p, rows: people.get(p.id) ?? [] })).map((x) => ({ ...x, npis: new Set(x.rows.map((r) => r.npi)).size })).filter((x) => x.npis > 0).sort((a, b) => b.npis - a.npis);
  const pick = choices.find((x) => x.p.id === query.prof) ?? choices.find((x) => x.p.kind !== "advanced") ?? choices[0];
  const head = (
    <div>
      <p className="text-sm"><Link href="/coding" className="underline">Coding patterns</Link></p>
      <h1 className="mt-3 text-xl font-semibold tracking-tight">{practice.name}</h1>
      <p className="mt-1 text-sm"><FindBusiness name={practice.name} city={practice.city} state={practice.states[0]} /></p>
      <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="text-muted-foreground">Group NPI</dt><dd className="num">{practice.npis.length === 0 ? "Not in CMS's current enrollment list, so the group may have closed or changed since 2024" : practice.npis.map((n, i) => <span key={n}>{i > 0 && ", "}<Link className="underline" prefetch={false} href={`/providers/${n}`}>{n}</Link></span>)}</dd>
        <dt className="text-muted-foreground">Enrolled in</dt><dd>{practice.states.join(", ")}</dd>
        <dt className="text-muted-foreground">Clinicians counted</dt><dd>{count(sole.length)} of {count(clinicians.length)} linked.{unclear > 0 && ` The other ${count(unclear)} had another group too, or CMS's list is incomplete, so their services are left out.`}{later > 0 && ` ${count(later)} ${later === 1 ? "is" : "are"} counted from CMS's April 2026 record because the 2024 lists do not mention them.`}</dd>
      </dl>
    </div>
  );
  if (!pick) return <div className="space-y-6">{head}<p className="max-w-3xl">No clinician can be placed with this group alone, so CMS&apos;s data cannot show its own pattern.</p></div>;

  const mix = codeMix(pick.rows);
  const states = [...Map.groupBy(pick.rows, (r) => r.state)].map(([s, r]) => ({ s, n: new Set(r.map((x) => x.npi)).size })).sort((a, b) => b.n - a.n);
  let peers, names;
  try {
    // A group spread over several states has no single set of state peers.
    peers = await choosePeers(pick.p.id, states[0].s, query.peers === "us" || states.length > 1);
    names = await getDescriptions([...mix.codes.map((c) => c.code), ...missingCodes(peers.rows)]);
  } catch (e) {
    console.error("practice peers failed", e);
    return down("The database");
  }
  const url = (extra: Record<string, string>) => `/coding/practice/${pac}?${new URLSearchParams({ prof: pick.p.id, ...extra })}`;
  const team = [...Map.groupBy(pick.rows, (r) => r.npi)].map(([npi, r]) => ({ npi, name: r[0].name, city: `${r[0].city}, ${r[0].state}`, mix: codeMix(r) })).sort((a, b) => b.mix.services - a.mix.services);
  return (
    <div className="space-y-8">
      {head}
      <section aria-labelledby="mix">
        <h2 id="mix" className="text-base font-semibold">Estimated code mix, {inText(pick.p)}, {live.version}</h2>
        {choices.length > 1 && <p className="text-sm">Also here: {choices.filter((x) => x !== pick).map((x, i) => <span key={x.p.id}>{i > 0 && ", "}<Link className="underline" prefetch={false} href={`/coding/practice/${pac}?prof=${x.p.id}`}>{inText(x.p)} ({count(x.npis)})</Link></span>)}</p>}
        <p className="text-sm text-muted-foreground">{count(mix.services)} services from {count(pick.npis)} {pick.npis === 1 ? "clinician" : "clinicians"}.</p>
        <PeerNote rows={peers.rows} state={peers.state} name={inText(pick.p)} href={states.length === 1 && (peers.state || query.peers === "us") ? { state: url({}), us: url({ peers: "us" }) } : null} />
        <GroupTable mix={mix} peers={peers.rows} names={names} team={pick.npis} />
        <Missing mix={mix} peers={peers.rows} names={names} />
      </section>
      {pick.npis > TREND_MAX ? <p className="text-sm text-muted-foreground">Yearly trends are shown for practices with up to {TREND_MAX} counted clinicians.</p>
        : <Suspense key={`${pick.p.id}${query.trend}`} fallback={<p role="status" className="text-sm text-muted-foreground">Loading earlier years from Medicare…</p>}><PracticeTrend pac={pac} npis={team.map((t) => t.npi)} profession={pick.p} team={query.trend === "team"} url={url} /></Suspense>}
      <section aria-labelledby="team">
        <h2 id="team" className="text-base font-semibold">Clinicians counted</h2>
        <Table className="num mt-3">
          <thead><TableRow><TableHead>Name</TableHead><TableHead>Location</TableHead><TableHead className="text-right">Services</TableHead><TableHead >Top codes</TableHead></TableRow></thead>
          <tbody>{team.slice(0, query.all === "1" ? undefined : FIRST).map((t) => (
            <TableRow key={t.npi}><TableCell><Link className="font-medium underline" prefetch={false} href={`/coding/${t.npi}`}>{t.name}</Link> <FindPerson className="ml-2" name={t.name} work={pick.p.kind === "facility" ? "" : inText(pick.p)} city={t.city} /></TableCell><TableCell>{t.city}</TableCell><TableCell className="text-right">{count(t.mix.services)}</TableCell><TableCell >{t.mix.codes.slice(0, 3).map((c) => `${c.code} ${Math.round(c.share * 100)}%`).join(", ")}</TableCell></TableRow>))}</tbody>
        </Table>
        {query.all !== "1" && team.length > FIRST && <p className="mt-3 text-sm"><Link className="underline" prefetch={false} href={url({ all: "1" })}>Show all {count(team.length)}</Link></p>}
      </section>
      <Cautions group kind={pick.p.kind} />
    </div>
  );
}

async function PracticeTrend({ pac, npis, profession, team, url }: { pac: string; npis: string[]; profession: Profession; team: boolean; url: (extra: Record<string, string>) => string }) {
  const fits = (type: string) => (profession.kind === "advanced" ? isAdvanced(type) : professionOf(type)?.id === profession.id);
  const view = (label: string, href: string, on: boolean) => <Link href={href} scroll={false} prefetch={false} aria-current={on ? "true" : undefined} className={on ? "font-medium" : "underline"}>{label}</Link>;
  const views = <p className="my-2 flex flex-wrap gap-x-5 text-sm">{view("Same clinicians every year", url({}), !team)}{view("Actual team each year", url({ trend: "team" }), team)}</p>;
  const none = (why: string) => <section aria-labelledby="trend"><h2 id="trend" className="text-base font-semibold">Code mix by year</h2>{views}<p className="max-w-3xl text-sm text-muted-foreground">{why}</p></section>;

  let years: { year: number; rows: NamedRow[] | null }[], note: string;
  if (team) {
    let found: TeamYear[] | null;
    try { found = await teamYears(pac, TREND_MAX); } catch (e) {
      console.error("team years failed", e);
      return none("Medicare's group lists are not responding. Please try again in a minute.");
    }
    years = (found ?? []).map(({ year, rows }) => ({ year, rows: rows && rows.filter((r) => fits(r.type)) }));
    if (years.filter((y) => y.rows?.some((r) => !r.drug)).length < 2) return none("Medicare's lists do not show enough of this practice's earlier teams to draw a trend.");
    note = "Counts everyone whose Medicare billing all went through this practice that year, including people who have since left. Hiring and departures move these lines too. Medicare's group lists start in January 2022, so 2021 is the first year, and it rests on one list instead of two.";
  } else {
    const all = (await npiYears(npis)).map(({ year, rows }) => ({ year, rows: rows && rows.filter((r) => fits(r.type)) })), same = sameClinicians(all);
    if (!same) return none("None of these clinicians billed Medicare in more than one year.");
    years = all.filter((y) => y.year >= same.from).map(({ year, rows }) => ({ year, rows: rows && rows.filter((r) => same.npis.has(r.npi)) }));
    note = `Follows only the ${count(same.npis.size)} of ${count(npis.length)} clinicians who billed Medicare in every year shown, so hiring and departures cannot move the lines. Some may have worked for another practice in the earlier years.`;
  }
  const mixes = years.map(({ year, rows }) => ({ year, mix: rows && codeMix(rows), clinicians: new Set(rows?.filter((r) => !r.drug).map((r) => r.npi)).size }));
  let names;
  try { names = await getDescriptions([...new Set(mixes.flatMap((y) => y.mix?.codes.map((c) => c.code) ?? []))]); } catch (e) {
    console.error("trend names failed", e);
    names = new Map<string, string>();
  }
  return <Trend years={mixes} names={names} note={note} views={views} />;
}
