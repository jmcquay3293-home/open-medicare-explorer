import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Alert, Cautions, CodingTable, count, Missing, missingCodes, PeerNote } from "@/components/coding-table";
import { FindPerson } from "@/components/find";
import { Trend } from "@/components/trend";
import { clinicianYears } from "@/lib/coding/live";
import { advancedProfession, inText, isAdvanced, professionOf } from "@/lib/coding/professions";
import { choosePeers, getDescriptions, getPracticesOf } from "@/lib/coding/queries";
import { codeMix } from "@/lib/coding/stats";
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

  if (!latest.rows) return <div className="space-y-4">{Back}<h1 className="text-xl font-semibold tracking-tight">NPI {npi}</h1><Alert>Medicare&apos;s billing data is not responding. Please try again in a minute.</Alert></div>;
  const mix = codeMix(latest.rows), who = latest.rows[0], advanced = who && isAdvanced(who.type);
  if (!who || !(advanced || professionOf(who.type)) || mix.codes.length === 0) return (
    <div className="space-y-4">{Back}<h1 className="text-xl font-semibold tracking-tight">{who?.name || `NPI ${npi}`}</h1>
      <p className="max-w-3xl">{who && !advanced && !professionOf(who.type)
        ? <>CMS lists this provider as {who.type}. Coding patterns do not cover that specialty. See the {profile} for their billing.</>
        : <>CMS published no billing under this NPI for {latest.year}. For a group that is normal, because CMS lists billing under each clinician. Try searching for the group by name, or see the {profile}.</>}</p></div>
  );

  let peers, practices, names, profession;
  try {
    practices = await getPracticesOf(npi);
    profession = professionOf(who.type) ?? advancedProfession(practices.map((p) => p.specialty));
    peers = await choosePeers(profession.id, who.state, national);
    names = await getDescriptions([...new Set([...years.flatMap((y) => (y.rows ?? []).map((r) => r.code)), ...missingCodes(peers.rows)])]);
  } catch (e) {
    console.error("clinician coding failed", e);
    return <div className="space-y-4">{Back}<h1 className="text-xl font-semibold tracking-tight">{who.name}</h1><Alert>The database is not responding. Please try again in a minute.</Alert></div>;
  }
  return (
    <div className="space-y-8">
      <div>
        {Back}
        <h1 className="mt-3 text-xl font-semibold tracking-tight">{who.name}</h1>
        <p className="mt-1 text-muted-foreground">{who.type}, {who.city}, {who.state}. NPI <span className="num">{npi}</span>. See the {profile} for rates and payments.</p>
        {profession.kind !== "facility" && <p className="mt-1 text-sm"><FindPerson name={who.name} work={who.type} city={who.city} state={who.state} /></p>}
        {practices.length > 0 && <p className="mt-2 text-sm">{practices.length === 1 ? "Group on file: " : "Groups on file: "}{practices.map((p, i) => <span key={p.pac_id}>{i > 0 && "; "}<Link className="underline" prefetch={false} href={`/coding/practice/${p.pac_id}`}>{p.name}</Link></span>)}</p>}
      </div>
      <section aria-labelledby="mix">
        <h2 id="mix" className="text-base font-semibold">Code mix, {latest.year}</h2>
        <p className="text-sm text-muted-foreground">{count(mix.services)} services on file.</p>
        <PeerNote chart rows={peers.rows} state={peers.state} name={inText(profession)} href={peers.state || national ? { state: `/coding/${npi}`, us: `/coding/${npi}?peers=us` } : null} />
        <CodingTable mix={mix} peers={peers.rows} names={names} />
        <Missing mix={mix} peers={peers.rows} names={names} />
      </section>
      <Trend years={years.map((y) => ({ year: y.year, mix: y.rows && codeMix(y.rows), clinicians: 1 }))} names={names} />
      <Cautions kind={profession.kind} />
    </div>
  );
}
