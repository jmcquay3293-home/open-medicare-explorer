import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Alert, count } from "@/components/coding-table";
import { Boxes, ProspectTabs } from "@/components/prospects";
import { SubmitButton } from "@/components/submit-button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { MIN_BUSY, OWNER_PLACES, OWNER_SIZES, OWNER_SORTS, OWNER_SPECIALTIES, OWNER_TYPES, ownerQuery, readOwnerFilters, specialtyLabel } from "@/lib/prospects/established-filters";
import { phone } from "@/lib/prospects/filters";
import { getOwners, type OwnerRow } from "@/lib/prospects/owner-queries";
import { EXPORT_MAX, PAGE_SIZE } from "@/lib/prospects/queries";
import { STATES } from "@/lib/states";

export const metadata: Metadata = { title: "Established practices", robots: { index: false } };

export default async function EstablishedPage({ searchParams }: PageProps<"/prospects/established">) {
  const f = readOwnerFilters(await searchParams);
  let rows: OwnerRow[] = [], down = false;
  try { rows = await getOwners(f, PAGE_SIZE, (f.page - 1) * PAGE_SIZE); } catch (e) {
    console.error("established failed", e);
    down = true;
  }
  const total = rows[0]?.total ?? 0, last = Math.ceil(total / PAGE_SIZE);
  return (
    <div className="space-y-8">
      <ProspectTabs on="established" />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Established practices</h1>
        <p className="mt-1 max-w-2xl text-muted-foreground">Practices that bill Medicare, one row per owner. It opens on therapy practices with 3 or more therapists and 2 or more locations.</p>
      </div>
      <Form action="/prospects/established" key={ownerQuery(f)} className="space-y-5 rounded-md border bg-card p-4 sm:p-6">
        <input type="hidden" name="go" value="1" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5"><Label htmlFor="state">State</Label><NativeSelect id="state" name="state" defaultValue={f.state}><option value="">All states</option>{STATES.map((s) => <option key={s}>{s}</option>)}</NativeSelect></div>
          <div className="space-y-1.5"><Label htmlFor="city">City</Label><Input id="city" name="city" defaultValue={f.city} maxLength={40} autoComplete="off" /></div>
          <div className="space-y-1.5"><Label htmlFor="size">Size</Label><NativeSelect id="size" name="size" defaultValue={f.size}>{OWNER_SIZES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</NativeSelect></div>
          <div className="space-y-1.5"><Label htmlFor="places">Locations, therapy only</Label><NativeSelect id="places" name="places" defaultValue={f.places}>{OWNER_PLACES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</NativeSelect></div>
          <div className="space-y-1.5"><Label htmlFor="sort">Rank by</Label><NativeSelect id="sort" name="sort" defaultValue={f.sort}>{OWNER_SORTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</NativeSelect></div>
          <div className="space-y-1.5"><Label htmlFor="q">Name</Label><Input id="q" name="q" defaultValue={f.q} maxLength={80} autoComplete="off" /></div>
        </div>
        <Boxes legend="Main specialty" name="sp" options={OWNER_SPECIALTIES} on={f.specialties} />
        <Boxes legend="Type of practice" name="type" options={OWNER_TYPES} on={f.types} />
        <Boxes legend="Athelas" name="customers" options={[{ id: "1", name: "Include possible Athelas customers" }]} on={f.customers ? ["1"] : []} />
        <SubmitButton label="Show practices" busy="Loading…" />
      </Form>
      <div aria-live="polite" className="space-y-3">
        {down ? <Alert>The database is not responding. Please try again in a minute.</Alert>
          : f.specialties.length === 0 || f.types.length === 0 ? <Alert>Pick at least one specialty and one type of practice.</Alert>
          : total === 0 ? <Alert>No practices match{f.page > 1 ? " on this page" : ""}. Try “2 or more, or possibly” under Locations, or another size, city or type.</Alert> : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h2 className="text-lg font-semibold">{count(total)} {total === 1 ? "owner" : "owners"}</h2>
              <a className="text-sm underline" href={`/prospects/established/export?${ownerQuery(f)}`}>Download CSV{total > EXPORT_MAX && ` (first ${count(EXPORT_MAX)})`}</a>
            </div>
            <p className="max-w-3xl text-sm text-muted-foreground">{f.sort === "volume" || f.sort === "busy" ? "Volume counts only clinicians who bill nowhere else, so practices that share staff rank lower than they should. Therapy services are mostly 15-minute units, not visits. " : ""}{f.sort === "joined" ? "New clinicians first registered in the last 180 days with this practice's phone number. Possible ones share only its address. It can mean hiring, or a replacement. " : ""}Locations can still be missing, and nothing here shows whether a practice needs help. Check the website before you call. <Link className="underline" href="/methodology">How this list is built</Link></p>
            <Table className="min-w-[68rem]">
              <thead><TableRow><TableHead>Practice</TableHead><TableHead>Locations and signals</TableHead><TableHead>Clinicians</TableHead><TableHead>Medicare services, 2024</TableHead><TableHead>Main address</TableHead><TableHead className="pr-0">Official</TableHead></TableRow></thead>
              <tbody>{rows.map((r, i) => <Row key={r.id} r={r} rank={(f.page - 1) * PAGE_SIZE + i + 1} />)}</tbody>
            </Table>
            {last > 1 && <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
              {f.page > 1 && <Link className="underline" prefetch={false} href={`/prospects/established?${ownerQuery(f, f.page - 1)}`}>Previous</Link>}
              <span className="num text-muted-foreground">Page {f.page} of {count(last)}</span>
              {f.page < last && <Link className="underline" prefetch={false} href={`/prospects/established?${ownerQuery(f, f.page + 1)}`}>Next</Link>}
            </nav>}
          </>
        )}
      </div>
    </div>
  );
}

function Joined({ list }: { list: string[] }) {
  return <li>{list.length} new {list.length === 1 ? "clinician" : "clinicians"}: {list.slice(0, 3).map((x, i) => { const [npi, date] = x.split(" "); return <span key={npi}>{i > 0 && ", "}<Link className="num underline" prefetch={false} href={`/providers/${npi}`}>{new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</Link></span>; })}{list.length > 3 && ` and ${count(list.length - 3)} more`}</li>;
}

function Row({ r, rank }: { r: OwnerRow; rank: number }) {
  return (
    <TableRow>
      <TableCell className="max-w-64"><span className="num">{rank}.</span> <Link className="font-medium underline" prefetch={false} href={`/coding/practice/${r.pacs[0]}`}>{r.name}</Link>{r.dba && r.dba !== r.name && <span className="block text-muted-foreground">Also {r.dba}</span>}
        <span className="block text-muted-foreground">{OWNER_TYPES.find((t) => t.id === r.type)?.name}{r.since && `, registered ${r.since}`}</span>{r.pacs.length > 1 && <span className="block text-muted-foreground">Other groups: {r.pacs.slice(1, 6).map((id, i) => <span key={id}>{i > 0 && ", "}<Link className="num underline" prefetch={false} href={`/coding/practice/${id}`}>{i + 2}</Link></span>)}{r.pacs.length > 6 && ` and ${count(r.pacs.length - 6)} more`}</span>}{r.customer && <span className="block font-medium">May be Athelas customer {r.customer}</span>}</TableCell>
      <TableCell className="max-w-56"><ul><li>{r.offices === 0 ? "No office on file" : `${count(r.offices)} ${r.offices === 1 ? "office" : "offices"}`}</li>{r.fit.filter((x) => !x.endsWith(" offices") && x !== "High Medicare volume").map((x) => <li key={x}>{x}</li>)}{r.offices_possible > 0 && <li className="text-muted-foreground">{count(r.offices_possible)} more possible</li>}{r.joined.length > 0 && <Joined list={r.joined} />}{r.joined_possible > 0 && <li className="text-muted-foreground">{count(r.joined_possible)} possible new {r.joined_possible === 1 ? "clinician" : "clinicians"}</li>}</ul></TableCell>
      <TableCell className="num max-w-52"><span className="font-medium">{count(r.clinicians)}</span><span className="block text-muted-foreground">{r.specialties.slice(0, 4).map((s) => `${specialtyLabel(s)} ${count(r.mix[s])}`).join(", ")}</span></TableCell>
      <TableCell className="num max-w-48">{r.placed === 0 ? <span className="text-muted-foreground">Cannot be placed</span> : <><span className="font-medium">{count(r.services)}</span>{r.placed >= MIN_BUSY && <span className="block text-muted-foreground">{count(r.services / r.placed)} per clinician</span>}<span className="block text-muted-foreground">from {count(r.placed)} of {count(r.clinicians)} clinicians</span></>}</TableCell>
      <TableCell className="max-w-56">{r.street}<span className="block">{[r.city, r.state].filter(Boolean).join(", ")} {r.zip}</span>{r.phone && <a className="num underline" href={`tel:${r.phone}`}>{phone(r.phone)}</a>}{r.states.length > 1 && <span className="block text-muted-foreground">{r.states.length > 6 ? `${r.states.length} states` : r.states.join(", ")}</span>}</TableCell>
      <TableCell className="max-w-48 pr-0">{r.official}{r.title && <span className="block text-muted-foreground">{r.title}</span>}{r.official_phone && r.official_phone !== r.phone && <a className="num underline" href={`tel:${r.official_phone}`}>{phone(r.official_phone)}</a>}</TableCell>
    </TableRow>
  );
}
