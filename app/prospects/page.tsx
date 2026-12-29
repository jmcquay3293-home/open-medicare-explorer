import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Alert, count } from "@/components/coding-table";
import { SubmitButton } from "@/components/submit-button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { KINDS, PERIODS, phone, readFilters, SIZES, toQuery } from "@/lib/prospects/filters";
import { countUnknown, EXPORT_MAX, getProspects, getRegistryDate, PAGE_SIZE, type Prospect } from "@/lib/prospects/queries";
import { SPECIALTIES, specialtyName } from "@/lib/prospects/specialties";
import { STATES } from "@/lib/states";

export const metadata: Metadata = { title: "Prospects", robots: { index: false } };
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function Boxes({ legend, name, options, on }: { legend: string; name: string; options: readonly { id: string; name: string }[]; on: string[] }) {
  return (
    <fieldset><legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">{options.map((o) => (
        <label key={o.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} value={o.id} defaultChecked={on.includes(o.id)} className="size-4 accent-primary" />{o.name}</label>))}</div>
    </fieldset>
  );
}

export default async function ProspectsPage({ searchParams }: PageProps<"/prospects">) {
  const f = readFilters(await searchParams);
  let rows: Prospect[] = [], through: string | null = null, unknown = 0, down = false;
  try { [rows, through, unknown] = await Promise.all([getProspects(f, PAGE_SIZE, (f.page - 1) * PAGE_SIZE), getRegistryDate(), countUnknown(f)]); } catch (e) {
    console.error("prospects failed", e);
    down = true;
  }
  const total = rows[0]?.total ?? 0, last = Math.ceil(total / PAGE_SIZE);
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New and growing practices</h1>
        <p className="mt-1 max-w-2xl text-muted-foreground">Outpatient practices that recently registered for an NPI or added a location.{through && ` Registry data through ${day(through)}.`}</p>
      </div>
      <Form action="/prospects" key={toQuery(f)} className="space-y-5 rounded-md border bg-card p-4 sm:p-6">
        <input type="hidden" name="go" value="1" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5"><Label htmlFor="state">State</Label><NativeSelect id="state" name="state" defaultValue={f.state}><option value="">All states</option>{STATES.map((s) => <option key={s}>{s}</option>)}</NativeSelect></div>
          <div className="space-y-1.5"><Label htmlFor="city">City</Label><Input id="city" name="city" defaultValue={f.city} maxLength={40} autoComplete="off" /></div>
          <div className="space-y-1.5"><Label htmlFor="period">When</Label><NativeSelect id="period" name="period" defaultValue={f.period}>{PERIODS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect></div>
          <div className="space-y-1.5"><Label htmlFor="size">Size</Label><NativeSelect id="size" name="size" defaultValue={f.size}>{SIZES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</NativeSelect></div>
        </div>
        <Boxes legend="Specialty" name="sp" options={SPECIALTIES} on={f.specialties} />
        <Boxes legend="Type of lead" name="kind" options={KINDS} on={f.kinds} />
        <SubmitButton label="Show practices" busy="Loading…" />
      </Form>
      <div aria-live="polite" className="space-y-3">
        {unknown > 0 && <p className="text-sm">{count(unknown)} more {unknown === 1 ? "lead has" : "leads have"} an unknown size, so {unknown === 1 ? "it isn't" : "they aren't"} in this list. <Link className="underline" prefetch={false} href={`/prospects?${toQuery({ ...f, size: "unknown" })}`}>Show {unknown === 1 ? "it" : "them"}</Link></p>}
        {down ? <Alert>The database is not responding. Please try again in a minute.</Alert>
          : !through ? <Alert>The registry has not been loaded yet.</Alert>
          : f.specialties.length === 0 || f.kinds.length === 0 ? <Alert>Pick at least one specialty and one type of lead.</Alert>
          : total === 0 ? <Alert>No practices match{f.page > 1 ? " on this page" : ""}. Try a longer period, all sizes, another city or more specialties.</Alert> : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h2 className="text-lg font-semibold">{count(total)} {total === 1 ? "practice" : "practices"}</h2>
              <a className="text-sm underline" href={`/prospects/export?${toQuery(f)}`}>Download CSV{total > EXPORT_MAX && ` (first ${count(EXPORT_MAX)})`}</a>
            </div>
            <p className="max-w-3xl text-sm text-muted-foreground">These labels are inferred from registry records, so check a practice before you call. <Link className="underline" href="/methodology">How they are decided</Link></p>
            <Table className="min-w-[60rem]">
              <thead><TableRow><TableHead>Practice</TableHead><TableHead>Why it is here</TableHead><TableHead>Location</TableHead><TableHead>Official</TableHead><TableHead>Registered</TableHead><TableHead className="pr-0 text-right">Owner size</TableHead></TableRow></thead>
              <tbody>{rows.map((r) => <Row key={r.npi} r={r} />)}</tbody>
            </Table>
            {last > 1 && <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
              {f.page > 1 && <Link className="underline" prefetch={false} href={`/prospects?${toQuery(f, f.page - 1)}`}>Previous</Link>}
              <span className="num text-muted-foreground">Page {f.page} of {count(last)}</span>
              {f.page < last && <Link className="underline" prefetch={false} href={`/prospects?${toQuery(f, f.page + 1)}`}>Next</Link>}
            </nav>}
          </>
        )}
      </div>
    </div>
  );
}

function Row({ r }: { r: Prospect }) {
  return (
    <TableRow>
      <TableCell className="max-w-64"><Link className="font-medium underline" prefetch={false} href={`/providers/${r.npi}`}>{r.name}</Link>{r.dba && r.dba !== r.name && <span className="block text-muted-foreground">Also {r.dba}</span>}<span className="block text-muted-foreground">{specialtyName(r.specialty)}</span></TableCell>
      <TableCell className="max-w-72"><span className="font-medium">{KINDS.find((k) => k.id === r.kind)?.name}</span><span className="block text-muted-foreground">{r.added ? `Added ${r.added}, seen ${day(r.added_on!)}` : r.reason}</span></TableCell>
      <TableCell className="max-w-56">{r.street}<span className="block">{r.city}, {r.state} {r.zip}</span>{r.phone && <a className="num underline" href={`tel:${r.phone}`}>{phone(r.phone)}</a>}</TableCell>
      <TableCell className="max-w-48">{r.official}{r.title && <span className="block text-muted-foreground">{r.title}</span>}{r.official_phone && r.official_phone !== r.phone && <a className="num underline" href={`tel:${r.official_phone}`}>{phone(r.official_phone)}</a>}</TableCell>
      <TableCell className="num whitespace-nowrap">{r.enumerated && day(r.enumerated)}</TableCell>
      <TableCell className="num max-w-44 pr-0 text-right">
        <span className="font-medium">{r.size === null ? "Unknown" : count(r.size)}</span>
        <span className="block text-muted-foreground">{count(r.nearby)} at this address</span>
        {r.owner_sites > 1 && <span className="block text-muted-foreground">{count(r.owner_clinicians)} across {count(r.owner_sites)} addresses</span>}
        {r.medicare !== null && <span className="block text-muted-foreground">Medicare: {count(r.medicare)} {r.medicare === 1 ? "therapist" : "therapists"}</span>}
        {r.possible > 0 && <span className="block text-muted-foreground">{count(r.possible)} possible {r.possible === 1 ? "match" : "matches"} not counted</span>}
      </TableCell>
    </TableRow>
  );
}
