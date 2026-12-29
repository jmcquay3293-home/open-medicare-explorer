import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, count, pct } from "@/components/coding-table";
import { SubmitButton } from "@/components/submit-button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { rankBillers, type FinderResult } from "@/lib/coding/finder";
import { codeRows } from "@/lib/coding/live";
import { professionById, PROFESSIONS, type Profession } from "@/lib/coding/professions";
import { getDescriptions, getLinks, getPeers, searchPractices, type PracticeHit } from "@/lib/coding/queries";
import type { PeerRow } from "@/lib/coding/stats";
import { isValidNpi } from "@/lib/providers/npi";
import { getLiveDataset } from "@/lib/queries";
import { PROVIDER_SOURCE } from "@/lib/cms/sources";
import { STATES } from "@/lib/states";

export const metadata: Metadata = { title: "Coding patterns", description: "How therapists, audiologists and dietitians code for Medicare, compared with their peers." };

const FIRST = 50;

export default async function CodingPage({ searchParams }: PageProps<"/coding">) {
  const p = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v ?? "").trim();
  const q = one(p.q).slice(0, 100), digits = q.replace(/[\s-]/g, "");
  const profession = professionById(one(p.prof)) ?? PROFESSIONS[1];
  const state = STATES.includes(one(p.state)) ? one(p.state) : "";
  const code = one(p.code).toUpperCase().slice(0, 10);

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Coding patterns</h1>
        <p className="mt-1 max-w-2xl text-muted-foreground">See which codes allied health clinicians bill to Original Medicare, how a clinician or practice compares with peers, and which practices bill a code most.</p>
      </div>

      <section aria-labelledby="compare" className="space-y-3">
        <h2 id="compare" className="text-lg font-semibold">Compare a clinician or practice</h2>
        <Form action="/coding" key={q} className="grid items-end gap-4 rounded-md border bg-card p-4 sm:grid-cols-[1fr_auto] sm:p-6">
          <div className="space-y-1.5"><Label htmlFor="q">NPI of a clinician or practice, or the name of a practice</Label><Input id="q" name="q" defaultValue={q} required minLength={3} maxLength={100} autoComplete="off" /></div>
          <SubmitButton label="Compare" busy="Searching…" />
        </Form>
        <p className="text-sm text-muted-foreground">To find a clinician by name, use the <Link href="/providers" className="underline">provider lookup</Link>.</p>
        <div aria-live="polite">{q && <Practices q={q} digits={digits} />}</div>
      </section>

      <section aria-labelledby="find" className="space-y-3">
        <h2 id="find" className="text-lg font-semibold">Find who bills a code</h2>
        <Form action="/coding" key={`${profession.id}${state}${code}`} className="grid items-end gap-4 rounded-md border bg-card p-4 sm:grid-cols-[1fr_10rem_10rem_auto] sm:p-6">
          <div className="space-y-1.5"><Label htmlFor="prof">Profession</Label><NativeSelect id="prof" name="prof" defaultValue={profession.id}>{PROFESSIONS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</NativeSelect></div>
          <div className="space-y-1.5"><Label htmlFor="state">State</Label><NativeSelect id="state" name="state" defaultValue={state}><option value="">Whole country</option>{STATES.map((s) => <option key={s}>{s}</option>)}</NativeSelect></div>
          <div className="space-y-1.5"><Label htmlFor="code">Code</Label><Input id="code" name="code" defaultValue={code} placeholder={profession.sample} maxLength={5} autoComplete="off" /></div>
          <SubmitButton label="Show" busy="Loading…" />
        </Form>
        <p className="text-sm text-muted-foreground">Leave the code empty to see the most common codes. Pick a state and a code to rank practices.</p>
        <div aria-live="polite">{!q && <Finder profession={profession} state={state} code={code} all={one(p.all) === "1"} />}</div>
      </section>
    </div>
  );
}

async function Practices({ q, digits }: { q: string; digits: string }) {
  if (/^\d+$/.test(digits) && !isValidNpi(digits))
    return <Alert>{digits.length === 10 ? `${digits} is not a valid NPI. Its check digit does not match, so one of the numbers is probably mistyped.` : "An NPI has 10 digits."}</Alert>;
  const npi = isValidNpi(digits);
  let found: { hits: PracticeHit[]; more: boolean };
  try { found = await searchPractices(npi ? digits : q); } catch (e) {
    console.error("practice search failed", e);
    return <Alert>The database is not responding. Please try again in a minute.</Alert>;
  }
  if (npi) redirect(found.hits.length === 1 ? `/coding/practice/${found.hits[0].pac_id}` : `/coding/${digits}`);
  if (found.hits.length === 0) return <Alert>No practice with allied health billing matches “{q}”. CMS lists legal business names, which may differ from the name on the door.</Alert>;
  return (
    <>
      <p className="text-sm text-muted-foreground">{found.more ? `First ${found.hits.length} matches. Type more of the name to narrow the list.` : `${found.hits.length} ${found.hits.length === 1 ? "match" : "matches"}.`}</p>
      <ul className="mt-2 divide-y border-y">{found.hits.map((h) => (
        <li key={h.pac_id}><Link href={`/coding/practice/${h.pac_id}`} prefetch={false} className="grid gap-x-6 gap-y-0.5 py-3 hover:bg-accent sm:grid-cols-[1fr_1fr_auto] sm:px-2">
          <span className="font-medium">{h.name}</span>
          <span className="text-sm text-muted-foreground">{h.states.slice(0, 6).join(", ")}{h.states.length > 6 && ` and ${h.states.length - 6} more`} · {h.clinicians} {h.clinicians === 1 ? "clinician" : "clinicians"}</span>
          <span className="num text-sm text-muted-foreground">{h.npis[0] ?? "NPI not listed"}</span>
        </Link></li>))}</ul>
    </>
  );
}

async function Finder({ profession, state, code, all }: { profession: Profession; state: string; code: string; all: boolean }) {
  if (code && !/^[A-Z0-9]\d{3}[A-Z0-9]$/.test(code)) return <Alert>Codes have 5 characters, such as {profession.sample}.</Alert>;
  let peers: PeerRow[];
  try { peers = await getPeers(profession.id, state); } catch (e) {
    console.error("peer ranges failed", e);
    return <Alert>The database is not responding. Please try again in a minute.</Alert>;
  }
  if (!code || !state) return (
    <>
      {code && <Alert>Pick a state to rank practices for {code}. Meanwhile, here are the most common codes nationwide.</Alert>}
      <Overview profession={profession} state={state} peers={peers} />
    </>
  );

  let found: FinderResult;
  try {
    const live = await getLiveDataset(PROVIDER_SOURCE.dataset);
    if (!live) throw new Error("no provider dataset on file");
    const rows = await codeRows(live.uuid, profession, state, code);
    found = rankBillers(rows, await getLinks([...new Set(rows.map((r) => r.npi))]));
  } catch (e) {
    console.error("finder failed", e);
    return <Alert>Medicare&apos;s billing data is not responding. Please try again in a minute.</Alert>;
  }
  if (found.total === 0) return <Alert>No {profession.name.toLowerCase()} in {state} have {code} on file for 2024. Services to 10 or fewer patients per clinician are never published.</Alert>;
  const peer = peers.find((r) => r.code === code), name = (await getDescriptions([code])).get(code);
  const shown = all ? found.rows : found.rows.slice(0, FIRST);
  return (
    <div className="space-y-3 pt-2">
      <h3 className="font-semibold">{code}{name && ` ${name}`}: {profession.name.toLowerCase()} in {state}, 2024</h3>
      <div className="max-w-3xl space-y-1 text-sm text-muted-foreground">
        <p>{count(found.total)} services on file. {found.unassigned.clinicians > 0 && <>{pct(found.unassigned.services / found.total)} came from {count(found.unassigned.clinicians)} {found.unassigned.clinicians === 1 ? "clinician" : "clinicians"} with more than one group in the year. CMS does not say which group got what, so those are not in any total below.</>}</p>
        <p>Group totals are estimates. Rank shows volume, not quality or a problem.{peer && ` The usual range per patient day in ${state} is ${peer.perDay[0].toFixed(2)} to ${peer.perDay[2].toFixed(2)}.`}</p>
      </div>
      <Table className="num min-w-[48rem]">
        <thead><TableRow><TableHead className="text-right">Rank</TableHead><TableHead>Name</TableHead><TableHead>City</TableHead><TableHead>NPI</TableHead><TableHead className="text-right">Clinicians counted</TableHead><TableHead className="text-right">Not counted</TableHead><TableHead className="text-right">Services</TableHead><TableHead className="pr-0 text-right">Per patient day</TableHead></TableRow></thead>
        <tbody>{shown.map((r, i) => (
          <TableRow key={r.kind + r.id}>
            <TableCell className="text-right">{i + 1}</TableCell>
            <TableCell className="max-w-72"><Link className="font-medium underline" prefetch={false} href={r.kind === "practice" ? `/coding/practice/${r.id}` : `/coding/${r.id}`}>{r.name}</Link>{r.kind === "individual" && <span className="block text-muted-foreground">Individual, no group on file</span>}</TableCell>
            <TableCell>{r.city}</TableCell>
            <TableCell>{r.npis[0] ?? "Not listed"}{r.npis.length > 1 && ` and ${r.npis.length - 1} more`}</TableCell>
            <TableCell className="text-right">{r.kind === "organization" ? "" : count(r.clinicians)}</TableCell>
            <TableCell className="text-right">{r.shared > 0 ? count(r.shared) : ""}</TableCell>
            <TableCell className="text-right">{count(r.services)}</TableCell>
            <TableCell className="pr-0 text-right">{r.days > 0 && (r.services / r.days).toFixed(2)}</TableCell>
          </TableRow>))}</tbody>
      </Table>
      {found.rows.length === 0 && <p className="text-sm">Every clinician with this code has more than one group, so nobody can be ranked.</p>}
      {shown.length < found.rows.length && <p className="text-sm"><Link className="underline" prefetch={false} href={`/coding?${new URLSearchParams({ prof: profession.id, state, code, all: "1" })}`}>Show all {count(found.rows.length)}</Link></p>}
    </div>
  );
}

async function Overview({ profession, state, peers }: { profession: Profession; state: string; peers: PeerRow[] }) {
  if (peers.length === 0) return <Alert>Too few {profession.name.toLowerCase()} bill Medicare {state ? `in ${state} ` : ""}to describe a pattern.</Alert>;
  const top = peers.slice(0, 15), names = await getDescriptions(top.map((r) => r.code));
  return (
    <div className="space-y-3 pt-2">
      <h3 className="font-semibold">Most billed codes: {profession.name.toLowerCase()}, {state || "nationwide"}, 2024</h3>
      <p className="max-w-3xl text-sm text-muted-foreground">From {count(peers[0].peers)} clinicians with individual billing on file. The usual ranges run from the 10th to the 90th percentile of clinicians who have the code on file.</p>
      <Table className="num min-w-[48rem]">
        <thead><TableRow><TableHead>Code</TableHead><TableHead className="text-right">Services</TableHead><TableHead className="text-right">Share of all services</TableHead><TableHead className="text-right">Clinicians with this code</TableHead><TableHead className="text-right">Usual share for a clinician</TableHead><TableHead className="pr-0 text-right">Usual count per patient day</TableHead></TableRow></thead>
        <tbody>{top.map((r) => (
          <TableRow key={r.code}>
            <TableCell className="max-w-64">{state ? <Link className="font-medium underline" prefetch={false} href={`/coding?${new URLSearchParams({ prof: profession.id, state, code: r.code })}`}>{r.code}</Link> : <span className="font-medium">{r.code}</span>} <span className="text-muted-foreground">{names.get(r.code)}</span></TableCell>
            <TableCell className="text-right">{count(r.services)}</TableCell>
            <TableCell className="text-right">{pct(r.services / r.totalServices)}</TableCell>
            <TableCell className="text-right">{pct(r.billers / r.peers)}</TableCell>
            <TableCell className="text-right">{pct(r.share[0])} to {pct(r.share[2])}</TableCell>
            <TableCell className="pr-0 text-right">{r.perDay[0].toFixed(2)} to {r.perDay[2].toFixed(2)}</TableCell>
          </TableRow>))}</tbody>
      </Table>
    </div>
  );
}
