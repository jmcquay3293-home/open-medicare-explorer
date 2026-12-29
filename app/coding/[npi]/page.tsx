import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Alert, Cautions, CodingTable, count, Missing, missingCodes, pct, PeerNote } from "@/components/coding-table";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { clinicianYears } from "@/lib/coding/live";
import { professionOf } from "@/lib/coding/professions";
import { choosePeers, getDescriptions, getPracticesOf } from "@/lib/coding/queries";
import { codeMix, type Mix } from "@/lib/coding/stats";
import { isValidNpi } from "@/lib/providers/npi";

export const metadata: Metadata = { title: "Clinician coding pattern", robots: { index: false } };

export default async function ClinicianCoding({ params, searchParams }: PageProps<"/coding/[npi]">) {
  await connection();
  const { npi } = await params;
  if (!isValidNpi(npi)) notFound();
  const national = (await searchParams).peers === "us";
  const years = await clinicianYears(npi);
  const latest = years[years.length - 1];
  const Back = <p className="text-sm"><Link href="/coding" className="underline">Coding patterns</Link></p>;
  const profile = <Link className="underline" href={`/providers/${npi}`} prefetch={false}>provider page</Link>;

  if (!latest.rows) return <div className="space-y-4">{Back}<h1 className="text-2xl font-semibold tracking-tight">NPI {npi}</h1><Alert>Medicare&apos;s billing data is not responding. Please try again in a minute.</Alert></div>;
  const mix = codeMix(latest.rows), who = latest.rows[0], profession = who && professionOf(who.type);
  if (!who || !profession || mix.codes.length === 0) return (
    <div className="space-y-4">{Back}<h1 className="text-2xl font-semibold tracking-tight">{who?.name || `NPI ${npi}`}</h1>
      <p className="max-w-3xl">{who && !profession
        ? <>CMS lists this provider as {who.type}. Coding patterns cover physical and occupational therapists, speech-language pathologists, audiologists and dietitians only. See the {profile} for their billing.</>
        : <>CMS published no billing under this NPI for {latest.year}. For a group that is normal, because CMS lists billing under each clinician. Try searching for the group by name, or see the {profile}.</>}</p></div>
  );

  let peers, practices, names;
  try {
    [peers, practices] = await Promise.all([choosePeers(profession.id, who.state, national), getPracticesOf(npi)]);
    names = await getDescriptions([...mix.codes.map((c) => c.code), ...missingCodes(peers.rows)]);
  } catch (e) {
    console.error("clinician coding failed", e);
    return <div className="space-y-4">{Back}<h1 className="text-2xl font-semibold tracking-tight">{who.name}</h1><Alert>The database is not responding. Please try again in a minute.</Alert></div>;
  }
  return (
    <div className="space-y-10">
      <div>
        {Back}
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">{who.name}</h1>
        <p className="mt-1 text-muted-foreground">{who.type}, {who.city}, {who.state}. NPI <span className="num">{npi}</span>. See the {profile} for rates and payments.</p>
        {practices.length > 0 && <p className="mt-2 text-sm">{practices.length === 1 ? "Group on file: " : "Groups on file: "}{practices.map((p, i) => <span key={p.pac_id}>{i > 0 && "; "}<Link className="underline" prefetch={false} href={`/coding/practice/${p.pac_id}`}>{p.name}</Link></span>)}</p>}
      </div>
      <section aria-labelledby="mix">
        <h2 id="mix" className="text-lg font-semibold">Code mix, {latest.year}</h2>
        <p className="text-sm text-muted-foreground">{count(mix.services)} services on file.</p>
        <PeerNote chart rows={peers.rows} state={peers.state} name={profession.name} href={peers.state || national ? { state: `/coding/${npi}`, us: `/coding/${npi}?peers=us` } : null} />
        <CodingTable mix={mix} peers={peers.rows} names={names} />
        <Missing mix={mix} peers={peers.rows} names={names} />
      </section>
      <Trend years={years.map((y) => ({ year: y.year, mix: y.rows && codeMix(y.rows) }))} />
      <Cautions />
    </div>
  );
}

function Trend({ years }: { years: { year: number; mix: Mix | null }[] }) {
  const first = years.findIndex((y) => !y.mix || y.mix.services > 0);
  const shown = years.slice(first);
  if (shown.length < 2) return null;
  const totals = new Map<string, number>();
  for (const y of shown) for (const c of y.mix?.codes ?? []) totals.set(c.code, Math.max(totals.get(c.code) ?? 0, c.share));
  const codes = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([c]) => c);
  return (
    <section aria-labelledby="trend">
      <h2 id="trend" className="text-lg font-semibold">Share of services by year</h2>
      <p className="max-w-3xl text-sm text-muted-foreground">A dash means the code was not billed, or each setting had 10 or fewer patients. With few patients, codes can drop in and out for that reason alone.</p>
      <Table className="num mt-4">
        <thead><TableRow><TableHead>Code</TableHead>{shown.map((y, i) => <TableHead key={y.year} className={`text-right ${i === shown.length - 1 ? "pr-0" : ""}`}>{y.year}</TableHead>)}</TableRow></thead>
        <tbody>
          {codes.map((code) => <TableRow key={code}><TableCell className="font-medium">{code}</TableCell>{shown.map((y, i) => {
            const c = y.mix?.codes.find((x) => x.code === code);
            return <TableCell key={y.year} className={`text-right ${i === shown.length - 1 ? "pr-0" : ""}`}>{!y.mix ? "No answer" : c ? pct(c.share) : "–"}</TableCell>;
          })}</TableRow>)}
          <TableRow><TableCell className="text-muted-foreground">All services</TableCell>{shown.map((y, i) => <TableCell key={y.year} className={`text-right text-muted-foreground ${i === shown.length - 1 ? "pr-0" : ""}`}>{y.mix ? count(y.mix.services) : "No answer"}</TableCell>)}</TableRow>
        </tbody>
      </Table>
    </section>
  );
}
