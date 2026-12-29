import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { FindBusiness, FindPerson } from "@/components/find";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { loadAudit, type AuditRow, type Billing } from "@/lib/providers/audit";
import { isAdvanced, professionOf } from "@/lib/coding/professions";
import { isValidNpi } from "@/lib/providers/npi";
import type { Provider } from "@/lib/providers/nppes";
import type { Verdict } from "@/lib/providers/reconcile";

export const metadata: Metadata = { title: "Provider", robots: { index: false } };

const FIRST = 50;
const count = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const dollars = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const Alert = ({ children }: { children: React.ReactNode }) => <p role="alert" className="rounded-md bg-warning p-4 text-warning-foreground">{children}</p>;

export default async function ProviderPage({ params, searchParams }: PageProps<"/providers/[npi]">) {
  await connection(); // always at request time, so a brief outage is never saved as the page
  const { npi } = await params;
  if (!isValidNpi(npi)) notFound();
  const all = (await searchParams).all === "1";
  const { profile, billing } = await loadAudit(npi);
  const p = profile.ok ? profile.value : null, b = billing.ok ? billing.value : null;
  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm"><Link href="/providers" className="underline">Look up another provider</Link></p>
        <h1 className="mt-3 text-xl font-semibold tracking-tight">{p ? `${p.name}${p.credential ? `, ${p.credential}` : ""}` : `NPI ${npi}`}</h1>
        {p && <p className="mt-1 text-sm">{p.kind === "individual"
          ? <FindPerson name={p.name} work={p.specialties[0]?.name} city={p.locations[0]?.city} state={p.locations[0]?.state} />
          : <FindBusiness name={p.name} street={p.locations[0]?.line} city={p.locations[0]?.city} state={p.locations[0]?.state} />}</p>}
        {p ? <Profile p={p} /> : (
          <div className="mt-4"><Alert>{profile.ok
            ? "The NPPES registry does not list this NPI. The number is well formed, so it was either never issued or has been deactivated. The registry removes deactivated numbers and does not say which it is."
            : "The NPPES registry is not responding, so the profile is missing. Please try again in a minute."}</Alert></div>
        )}
      </div>
      {b ? <BillingSection npi={npi} b={b} all={all} /> : (
        <section aria-labelledby="billing" className="space-y-3">
          <h2 id="billing" className="text-base font-semibold">Original Medicare billing</h2>
          {billing.ok
            ? <p className="max-w-3xl text-sm text-muted-foreground">{p?.kind === "organization" && <><Link className="font-medium text-foreground underline" prefetch={false} href={`/coding?q=${npi}`}>See this practice&apos;s clinicians and codes</Link>, where CMS ties clinicians to it. </>}CMS published no billing for this NPI. Common reasons are that a group billed under its own NPI, every service went to 10 or fewer Medicare patients, or the provider did not bill Original Medicare Part B that year. Hospitals and home health agencies are in other datasets.</p>
            : <Alert>Medicare&apos;s billing data is not responding. Please try again in a minute.</Alert>}
        </section>
      )}
    </div>
  );
}

function Profile({ p }: { p: Provider }) {
  const [first, ...others] = p.locations;
  const facts: [string, React.ReactNode][] = [
    ["NPI", <span key="n" className="num">{p.npi}, {p.active ? "active" : "not active"}</span>],
    ["Type", p.kind === "individual" ? "Individual" : "Organization"],
    ["Specialties", p.specialties.length > 0 && <ul key="s">{p.specialties.map((s) => <li key={s.code}>{s.name}{s.primary && p.specialties.length > 1 && " (primary)"}{s.states.length > 0 && <span className="text-muted-foreground"> {s.states.join(", ")}</span>}</li>)}</ul>],
    ["Practice location", first && <Where a={first} />],
    ["Part of", p.parent],
    ["Other names", p.otherNames.join("; ")],
    ["Registry record", [p.enumerated && `issued ${day(p.enumerated)}`, p.updated && `updated ${day(p.updated)}`].filter(Boolean).join(", ")],
  ];
  return (
    <>
      <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        {facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="mb-2 sm:mb-0">{v}</dd></div>)}
      </dl>
      {others.length > 0 && (
        <details className="mt-3 text-sm"><summary className="cursor-pointer underline">{others.length} more practice {others.length === 1 ? "location" : "locations"}</summary>
          <ul className="mt-2 grid gap-3 sm:grid-cols-2">{others.map((a, i) => <li key={i}><Where a={a} /></li>)}</ul></details>
      )}
    </>
  );
}
type AddressProps = { a: Provider["locations"][number] };
const Where = ({ a }: AddressProps) => <>{a.line}, {a.city}, {a.state} {a.zip}{a.phone && <span className="num text-muted-foreground"> {a.phone}</span>}</>;

function BillingSection({ npi, b, all }: { npi: string; b: Billing; all: boolean }) {
  const shown = all ? b.rows : b.rows.slice(0, FIRST);
  const total = b.rows.reduce((s, r) => s + r.services * r.avgAllowed, 0);
  const priced = b.rows.filter((r) => r.verdict.kind !== "none");
  const matched = priced.filter((r) => ["match", "elsewhere", "between"].includes(r.verdict.kind)).length;
  const reduced = priced.filter((r) => r.verdict.kind === "below" && r.verdict.reduced).length;
  return (
    <section aria-labelledby="billing">
      <h2 id="billing" className="text-base font-semibold">Original Medicare billing, {b.year}</h2>
      <p className="text-sm text-muted-foreground">{b.use.specialty}, {b.use.city}, {b.use.state} {b.use.zip}. {b.place ? `Payment area: ${b.place.locality_name}, ${b.place.state}.` : "CMS's ZIP file does not give one payment area for this address, so there is no comparison."}</p>
      {(professionOf(b.use.specialty) || isAdvanced(b.use.specialty)) && <p className="mt-1 text-sm"><Link className="underline" prefetch={false} href={`/coding/${npi}`}>Compare this clinician&apos;s coding pattern with peers</Link></p>}
      <dl className="num mt-4 flex flex-wrap gap-x-12 gap-y-4">
        <div><dt className="text-sm text-muted-foreground">Total allowed</dt><dd className="text-2xl font-semibold">{dollars(total)}</dd></div>
        <div><dt className="text-sm text-muted-foreground">Services</dt><dd className="text-2xl">{count(b.rows.reduce((s, r) => s + r.services, 0))}</dd></div>
        {priced.length > 0 && <div><dt className="text-sm text-muted-foreground">Comparable rows that fit Medicare&apos;s rates</dt><dd className="text-2xl">{matched + reduced} of {priced.length}</dd></div>}
      </dl>
      <div className="mt-4 max-w-3xl space-y-1 text-sm text-muted-foreground">
        <p>Average allowed amounts are compared with the {b.year} fee schedule for the same place and setting.{b.share !== 100 && ` Medicare pays this profession ${b.share}% of that schedule, and the expected amounts reflect it.`}</p>
        {reduced > 0 && <p>{reduced} of those {reduced === 1 ? "is" : "are"} lower but fit Medicare&apos;s rule that pays less when several services share a day.</p>}
        <p>A difference is not a sign of an error. Assistants, both-sides procedures and shared visits also move the average, and this data does not show them.</p>
        <p>CMS leaves out services given to 10 or fewer patients, so totals run low.{b.use.truncated && " This provider has more rows than one request returns, so the list is incomplete."}</p>
        {!b.use.participating && <p>This provider was non-participating, which lowers Medicare&apos;s schedule by 5%. The expected amounts reflect that.</p>}
      </div>
      <Table className="num mt-4 min-w-[56rem]">
        <thead><TableRow><TableHead>Service</TableHead><TableHead>Setting</TableHead><TableHead className="text-right">Patients</TableHead><TableHead className="text-right">Services</TableHead><TableHead className="text-right">Average charge</TableHead><TableHead className="text-right">Average allowed</TableHead><TableHead className="text-right">Expected {b.year}</TableHead><TableHead>Comparison</TableHead><TableHead className="text-right">Denied nationally{b.denialYear && `, ${b.denialYear}`}</TableHead></TableRow></thead>
        <tbody>{shown.map((r) => <ServiceLine key={`${r.code}${r.facility}`} r={r} zip={b.use.zip} />)}</tbody>
      </Table>
      {shown.length < b.rows.length && <p className="mt-3 text-sm"><Link className="underline" prefetch={false} href={`/providers/${npi}?all=1`}>Show all {b.rows.length} services</Link>. These are the {FIRST} with the most Medicare spending.</p>}
    </section>
  );
}

function ServiceLine({ r, zip }: { r: AuditRow; zip: string }) {
  const link = `/calculator?${new URLSearchParams({ code: r.code, pos: r.facility ? "facility" : "office", zip })}`;
  return (
    <TableRow>
      <TableCell className="max-w-64"><Link href={link} prefetch={false} className="font-medium underline">{r.code}</Link> <span className="text-muted-foreground">{r.name}</span></TableCell>
      <TableCell>{r.facility ? "Facility" : "Office"}</TableCell>
      <TableCell className="text-right">{count(r.patients)}</TableCell>
      <TableCell className="text-right">{count(r.services)}</TableCell>
      <TableCell className="text-right">{money(r.avgCharge)}</TableCell>
      <TableCell className="text-right">{money(r.avgAllowed)}</TableCell>
      <TableCell className="text-right">{r.verdict.kind === "none" ? "" : range(r.verdict.expected)}</TableCell>
      <TableCell className="max-w-56">{verdictText(r.verdict)}</TableCell>
      <TableCell className="text-right">{r.denial ? rate(r.denial) : "Not published"}</TableCell>
    </TableRow>
  );
}

function range({ low, high }: { low: number; high: number }) {
  const [a, z] = [money(low), money(high)];
  return a === z ? a : `${a} to ${z}`;
}
function rate({ low, high }: { low: number; high: number }) {
  const [a, z] = [low.toFixed(1), high.toFixed(1)];
  return a === z ? `${a}%` : `${a}% to ${z}%`;
}
const PART = { full: "", professional: " for the professional part (26)", technical: " for the technical part (TC)" };
function verdictText(v: Verdict) {
  switch (v.kind) {
    case "match": return `Matches${PART[v.part].replace(" for", "")}`;
    case "elsewhere": return `Fits the rate at another practice location: ${v.areas.join(" or ")}${PART[v.part]}`;
    case "between": return `Between the rates where this provider works${PART[v.part]}`;
    case "below": return `${percent(v.percent)} below${PART[v.part]}${v.reduced ? ", fits the same-day reduction" : ""}`;
    case "above": return `${percent(v.percent)} above${PART[v.part]}`;
    case "none": return <span className="text-muted-foreground">{v.reason}</span>;
  }
}
const percent = (n: number) => `${Math.max(1, Math.round(n))}%`;
