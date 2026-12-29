import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { FindBusiness, FindPerson } from "@/components/find";
import { redirect } from "next/navigation";
import { Alert, count, pct } from "@/components/coding-table";
import { Pager } from "@/components/ui/page";
import { SubmitButton } from "@/components/submit-button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { inText, PROFESSIONS, type Profession } from "@/lib/coding/professions";
import { BILLER_PAGE, getCodeTotals, getDescriptions, getPeers, rankBillers, searchPractices, type Biller, type CodeTotals, type PracticeHit } from "@/lib/coding/queries";
import { codeSearchUrl, MATCHES, MAX_CODES, readCodeSearch, SHARES, SORTS, TEAMS, type CodeSearch } from "@/lib/coding/search";
import type { PeerRow } from "@/lib/coding/stats";
import { isValidNpi } from "@/lib/providers/npi";
import { STATES } from "@/lib/states";
import { typed } from "@/lib/text";

export const metadata: Metadata = { title: "Coding patterns", description: "How therapists and outpatient physicians code for Medicare, compared with their peers." };

const KINDS = [{ id: "therapy", name: "Therapy and allied health" }, { id: "physician", name: "Physicians" }, { id: "advanced", name: "Nurse practitioners and PAs" }, { id: "facility", name: "Facilities" }] as const;

export default async function CodingPage({ searchParams }: PageProps<"/coding">) {
  const p = await searchParams;
  const one = (v: string | string[] | undefined) => typed((Array.isArray(v) ? v[0] : v) ?? "");
  const q = one(p.q).slice(0, 100), digits = q.replace(/[\s-]/g, "");
  const search = readCodeSearch(p);

  // The form in use comes first, with its results.
  const compare = (
      <section aria-labelledby="compare" className="space-y-3">
        <h2 id="compare" className="text-base font-semibold">Compare a clinician or practice</h2>
        <Form action="/coding" key={q} className="grid items-end gap-4 rounded-lg border bg-card p-4 sm:grid-cols-[1fr_auto]">
          <div className="space-y-1.5"><Label htmlFor="q">NPI of a clinician or practice, or the name of a practice</Label><Input id="q" name="q" defaultValue={q} required minLength={3} maxLength={100} autoComplete="off" /></div>
          <SubmitButton label="Compare" busy="Searching…" />
        </Form>
        <p className="text-sm text-muted-foreground">To find a clinician by name, use the <Link href="/providers" className="underline">provider lookup</Link>.</p>
        <div aria-live="polite">{q && <Practices q={q} digits={digits} />}</div>
      </section>
  );
  const find = (
      <section aria-labelledby="find" className="space-y-3">
        <h2 id="find" className="text-base font-semibold">Find practices by code</h2>
        <Form action="/coding" key={codeSearchUrl(search)} className="space-y-4 rounded-lg border bg-card p-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_12rem_1fr]">
            <div className="space-y-1.5"><Label htmlFor="code">CPT or HCPCS codes, up to {MAX_CODES}</Label><Input id="code" name="code" defaultValue={[...search.codes, ...search.bad].join(" ")} placeholder="97110 97140" maxLength={60} autoComplete="off" /></div>
            <Pick id="state" label="State" value={search.state} options={[{ id: "", name: "Whole country" }, ...STATES.map((x) => ({ id: x, name: x }))]} />
            <div className="space-y-1.5"><Label htmlFor="prof">Specialty</Label><NativeSelect id="prof" name="prof" defaultValue={search.profession?.id ?? "ANY"}><option value="ANY">All specialties here</option>{KINDS.map((k) => <optgroup key={k.id} label={k.name}>{PROFESSIONS.filter((x) => x.kind === k.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}</NativeSelect></div>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Pick id="match" label="With several codes" value={search.match} options={MATCHES} />
            <Pick id="share" label="Share of services" value={search.share} options={SHARES} />
            <Pick id="team" label="Size" value={search.team} options={TEAMS} />
            <Pick id="sort" label="Order by" value={search.sort} options={SORTS} />
          </div>
          <SubmitButton label="Show" busy="Loading…" />
        </Form>
        <p className="text-sm text-muted-foreground">Search by code, or pick a specialty and leave the codes empty to see what it bills most. Medicare has no urgent care specialty, so those clinicians are listed under their own.</p>
        <div aria-live="polite">{!q && <Finder s={search} />}</div>
      </section>
  );
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Coding patterns</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">See which codes therapists and outpatient physicians bill to Original Medicare, how a clinician or practice compares with peers, and which practices bill a code most.</p>
      </div>

      {q ? <>{compare}{find}</> : <>{find}{compare}</>}
    </div>
  );
}

function Pick({ id, label, value, options }: { id: string; label: string; value: string; options: readonly { id: string; name: string }[] }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label><NativeSelect id={id} name={id} defaultValue={value}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</NativeSelect></div>;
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
  if (found.hits.length === 0) return <Alert>No practice in these specialties matches “{q}”. CMS lists legal business names, which may differ from the name on the door.</Alert>;
  return (
    <>
      <p className="text-sm text-muted-foreground">{found.more ? `First ${found.hits.length} matches. Type more of the name to narrow the list.` : `${found.hits.length} ${found.hits.length === 1 ? "match" : "matches"}.`}</p>
      <ul className="mt-2 divide-y overflow-hidden rounded-lg border bg-card">{found.hits.map((h) => (
        <li key={h.pac_id}><Link href={`/coding/practice/${h.pac_id}`} prefetch={false} className="grid gap-x-6 gap-y-0.5 px-4 py-2.5 text-sm hover:bg-accent sm:grid-cols-[1fr_1fr_auto]">
          <span className="font-medium">{h.name}</span>
          <span className="text-sm text-muted-foreground">{h.states.slice(0, 6).join(", ")}{h.states.length > 6 && ` and ${h.states.length - 6} more`} · {h.clinicians} {h.clinicians === 1 ? "clinician" : "clinicians"}</span>
          <span className="num text-sm text-muted-foreground">{h.npis[0] ?? "NPI not listed"}</span>
        </Link></li>))}</ul>
    </>
  );
}

async function Finder({ s }: { s: CodeSearch }) {
  if (s.bad.length > 0) return <Alert>{s.codes.length === MAX_CODES ? `Enter up to ${MAX_CODES} codes at a time.` : `${s.bad.join(", ")} ${s.bad.length === 1 ? "is not a code" : "are not codes"}. Codes have 5 characters, such as 97110.`}</Alert>;
  const where = s.state || "the whole country", who = s.profession ? `${inText(s.profession)}${s.profession.kind === "physician" ? " with their NPs and PAs" : ""}` : "all specialties here";
  let peers: PeerRow[] = [], rows: Biller[] = [], totals: CodeTotals | undefined, names = new Map<string, string>();
  try {
    if (s.profession) peers = await getPeers(s.profession.id, s.state);
    if (s.codes.length > 0) [rows, totals, names] = await Promise.all([rankBillers(s), getCodeTotals(s), getDescriptions(s.codes)]);
  } catch (e) {
    console.error("finder failed", e);
    return <Alert>The database is not responding. Please try again in a minute.</Alert>;
  }
  if (!totals) return s.profession ? <Overview s={s} profession={s.profession} peers={peers} /> : null;
  if (totals.services === 0) return <Alert>No billing for {s.codes.join(" or ")} on file for {who} in {where} in 2024. Drug codes are not covered, and services to 10 or fewer patients per clinician are never published.</Alert>;
  const single = s.codes.length === 1, peer = single ? peers.find((r) => r.code === s.codes[0]) : undefined, found = rows[0]?.found ?? 0, last = Math.ceil(found / BILLER_PAGE);
  return (
    <div className="space-y-3 pt-2">
      <h3 className="font-semibold">{single ? `${s.codes[0]} ${names.get(s.codes[0]) ?? ""}` : s.codes.join(s.match === "any" ? " or " : " and ")}: {who}, {s.state || "nationwide"}, 2024</h3>
      {!single && <ul className="num text-sm">{s.codes.map((c) => <li key={c}><span className="font-medium">{c}</span> {names.get(c)}</li>)}</ul>}
      <div className="max-w-3xl space-y-1 text-sm text-muted-foreground">
        <p>{count(totals.services)} services on file.{totals.unplacedClinicians > 0 && <> {pct(totals.unplacedServices / totals.services)} came from {count(totals.unplacedClinicians)} {totals.unplacedClinicians === 1 ? "clinician" : "clinicians"} whose group is unclear, usually because they had more than one. They count only in the high end, which can include the same service for more than one practice.</>}</p>
        <p>Share of mix is these codes divided by everything the counted clinicians billed, drugs left out. {s.sort === "least" || s.share === "only" ? "Medicare hides services to 10 or fewer patients per clinician, so a practice may bill more, or other codes, than shown." : "Order shows volume or mix, not quality or a problem."}{peer && ` For one ${s.profession?.kind === "physician" ? "physician" : "clinician"} who bills it, ${s.codes[0]} is usually ${pct(peer.share[0])} to ${pct(peer.share[2])} of services.`}</p>
      </div>
      {found === 0 ? <Alert>{s.page > 1 ? "There is nothing on this page." : "No practice fits. Try a lower share, any size, or fewer codes."}</Alert> : <>
        <p className="font-medium">{count(found)} {found === 1 ? "result" : "results"}</p>
        <Table className="num min-w-[60rem]">
          <thead><TableRow><TableHead>Name</TableHead><TableHead className="text-right">Services</TableHead><TableHead className="text-right">Share of mix</TableHead><TableHead>Location</TableHead><TableHead className="text-right">Clinicians counted</TableHead><TableHead className="text-right">Bill {single ? "this code" : "these codes"}</TableHead><TableHead className="text-right">Unclear clinicians</TableHead><TableHead className="text-right">High end</TableHead>{single && <TableHead className="text-right">Per patient day</TableHead>}<TableHead >NPI</TableHead></TableRow></thead>
          <tbody>{rows.map((r, i) => (
            <TableRow key={r.kind + r.id}>
              <TableCell className="max-w-72">{(s.page - 1) * BILLER_PAGE + i + 1}. <Link className="font-medium underline" prefetch={false} href={r.kind === "practice" ? `/coding/practice/${r.id}${s.profession ? `?prof=${s.profession.id}` : ""}` : `/coding/${r.id}`}>{r.name}</Link>{r.kind === "individual" && <span className="block text-muted-foreground">Individual, no group on file</span>}{r.kind === "individual" ? <FindPerson className="flex" name={r.name} work={s.profession ? inText(s.profession) : ""} city={r.city} state={s.state} /> : <FindBusiness className="flex" name={r.name} city={r.city} state={s.state || r.states[0]} />}</TableCell>
              <TableCell className="text-right">{count(r.services)}</TableCell>
              <TableCell className="text-right">{pct(r.share)}</TableCell>
              <TableCell>{r.city}{!s.state && r.states.length > 0 && `, ${r.states.length > 3 ? `${r.states.length} states` : r.states.join(", ")}`}</TableCell>
              <TableCell className="text-right">{r.kind === "organization" ? "" : count(r.team)}</TableCell>
              <TableCell className="text-right">{r.kind === "organization" ? "" : count(r.clinicians)}</TableCell>
              <TableCell className="text-right">{r.unclear > 0 ? count(r.unclear) : ""}</TableCell>
              <TableCell className="text-right">{r.most > r.services ? count(r.most) : ""}</TableCell>
              {single && <TableCell className="text-right">{r.days > 0 && (r.services / r.days).toFixed(2)}</TableCell>}
              <TableCell >{r.npis[0] ?? "Not listed"}{r.npis.length > 1 && ` and ${r.npis.length - 1} more`}</TableCell>
            </TableRow>))}</tbody>
        </Table>
        <Pager page={s.page} last={last} href={(page) => codeSearchUrl(s, { page })} />
      </>}
    </div>
  );
}

async function Overview({ s, profession, peers }: { s: CodeSearch; profession: Profession; peers: PeerRow[] }) {
  const state = s.state;
  if (peers.length === 0) return <Alert>Too few {inText(profession)} bill Medicare {state ? `in ${state} ` : ""}to describe a pattern.</Alert>;
  const top = peers.slice(0, 15), names = await getDescriptions(top.map((r) => r.code));
  return (
    <div className="space-y-3 pt-2">
      <h3 className="font-semibold">Most billed codes: {inText(profession)}, {state || "nationwide"}, 2024</h3>
      <p className="max-w-3xl text-sm text-muted-foreground">From {count(peers[0].peers)} {profession.kind === "facility" ? "centers" : "clinicians"} with billing on file. The usual ranges run from the 10th to the 90th percentile of those who have the code on file.</p>
      <Table className="num min-w-[48rem]">
        <thead><TableRow><TableHead>Code</TableHead><TableHead className="text-right">Services</TableHead><TableHead className="text-right">Share of all services</TableHead><TableHead className="text-right">{profession.kind === "facility" ? "Centers" : "Clinicians"} with this code</TableHead><TableHead className="text-right">Usual share for one</TableHead><TableHead className="text-right">Usual count per patient day</TableHead></TableRow></thead>
        <tbody>{top.map((r) => (
          <TableRow key={r.code}>
            <TableCell className="max-w-64"><Link className="font-medium underline" prefetch={false} href={codeSearchUrl(s, { codes: [r.code] })}>{r.code}</Link> <span className="text-muted-foreground">{names.get(r.code)}</span></TableCell>
            <TableCell className="text-right">{count(r.services)}</TableCell>
            <TableCell className="text-right">{pct(r.services / r.totalServices)}</TableCell>
            <TableCell className="text-right">{pct(r.billers / r.peers)}</TableCell>
            <TableCell className="text-right">{pct(r.share[0])} to {pct(r.share[2])}</TableCell>
            <TableCell className="text-right">{r.perDay[0].toFixed(2)} to {r.perDay[2].toFixed(2)}</TableCell>
          </TableRow>))}</tbody>
      </Table>
    </div>
  );
}
