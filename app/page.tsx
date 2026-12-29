import Form from "next/form";
import Link from "next/link";
import { Alert, count } from "@/components/coding-table";
import { SubmitButton } from "@/components/submit-button";
import { NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { dashUrl, DAYS, FEED_SORTS, fieldsOf, GROUP_SORTS, MATCHED, NPI_TYPES, readDash, type DashFilters, type Dir, type FeedSort, type GroupSort } from "@/lib/dashboard/filters";
import { FEED_PAGE, getFeed, getGroups, type FeedRow, type Group } from "@/lib/dashboard/queries";
import { OWNER_SPECIALTIES, ownerQuery, readOwnerFilters } from "@/lib/prospects/established-filters";
import { toQuery } from "@/lib/prospects/filters";
import { getRegistryDate } from "@/lib/prospects/queries";
import { CLINICS, clinicOf, SPECIALTIES, specialtyName } from "@/lib/prospects/specialties";
import { STATES } from "@/lib/states";

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const EVENT = { new: "Likely new practice", expanding: "Likely expanding", clinician: "New clinician" } as const;
type Metric = "fresh" | "growing" | "people" | "matched";

export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const f = readDash(await searchParams);
  let groups: Group[] = [], feed: FeedRow[] = [], through: string | null = null, down = false;
  try { [groups, feed, through] = await Promise.all([getGroups(f), getFeed(f), getRegistryDate()]); } catch (e) {
    console.error("dashboard failed", e);
    down = true;
  }
  const metrics: [Metric, string][] = [
    ...(f.npi === "1" ? [] : [["fresh", "New practices"], ["growing", "Expanding practices"]] as [Metric, string][]),
    ...(f.npi === "2" ? [] : [["people", "New clinicians"], ["matched", "Matched to a practice"]] as [Metric, string][]),
  ];
  const by: GroupSort = f.by === "discipline" || f.by === "clinic" || metrics.some(([m]) => m === f.by) ? f.by : metrics[0][0];
  const total = feed[0]?.total ?? 0, last = Math.ceil(total / FEED_PAGE), span = DAYS.find((d) => d.id === f.days)!.name.toLowerCase();
  const week = through && new Date(Date.parse(through) - 7 * 86_400_000).toISOString().slice(0, 10);
  // Added locations are only seen since the first weekly update, so an earlier period would look too small.
  const comparable = through !== null && Date.parse(through) - 2 * Number(f.days) * 86_400_000 >= Date.parse("2026-12-27");
  const fields = fieldsOf(f.field), known = OWNER_SPECIALTIES.map((s) => s.id as string).filter((id) => fields.includes(id));
  const owners = ownerQuery({ ...readOwnerFilters({}), state: f.state, specialties: known, types: known.every((id) => clinicOf(id)?.id === "therapy") ? ["therapy"] : ["therapy", "physician"], sort: "joined" });
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New practices and clinicians</h1>
        <p className="mt-1 max-w-2xl text-muted-foreground">Who just registered for an NPI, updated every Tuesday.{through && ` Registry data through ${day(through)}.`}</p>
      </div>
      <Form action="/" key={dashUrl(f)} className="space-y-4 rounded-md border bg-card p-4 sm:p-6">
        {Object.entries({ sort: f.sort, dir: f.dir, by: f.by, bydir: f.bydir }).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <Pick id="state" label="State" value={f.state}><option value="">All states</option>{STATES.map((s) => <option key={s}>{s}</option>)}</Pick>
          <Pick id="field" label="Discipline or clinic type" value={f.field} wide>
            <option value="">All disciplines</option>
            <optgroup label="Clinic type">{CLINICS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
            <optgroup label="Discipline">{SPECIALTIES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
          </Pick>
          <Pick id="npi" label="NPI type" value={f.npi} wide>{NPI_TYPES.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</Pick>
          <Pick id="days" label="When" value={f.days}>{DAYS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Pick>
          {f.npi === "2" ? <input type="hidden" name="matched" value={f.matched} /> : <Pick id="matched" label="Clinicians in the list" value={f.matched} wide>{MATCHED.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Pick>}
        </div>
        <SubmitButton label="Update" busy="Loading…" />
      </Form>
      {down ? <Alert>The database is not responding. Please try again in a minute.</Alert> : !through ? <Alert>The registry has not been loaded yet.</Alert> : (
        <div aria-live="polite" className="space-y-10">
          <dl className={`grid grid-cols-2 gap-4 ${metrics.length > 2 ? "lg:grid-cols-4" : ""}`}>{metrics.map(([m, label]) => (
            <div key={m} className="rounded-md border bg-card p-4">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="num mt-1 text-2xl font-semibold">{count(sum(groups, m))}</dd>
              <dd className="num text-sm text-muted-foreground">{m === "growing" && !comparable ? "Added locations count from Dec 27, 2026" : `${count(sum(groups, `${m}Before`))} in the ${f.days} days before`}</dd>
            </div>))}</dl>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">By discipline, {span}</h2>
            <Table className="min-w-[36rem]">
              <thead><TableRow>
                <GroupHead f={f} by={by} id="discipline">Discipline</GroupHead><GroupHead f={f} by={by} id="clinic">Clinic type</GroupHead>
                {metrics.map(([m, label], i) => <GroupHead key={m} f={f} by={by} id={m} right end={i === metrics.length - 1}>{label}</GroupHead>)}
              </TableRow></thead>
              <tbody>{order(fields, groups, by, f.by === by ? f.bydir : GROUP_SORTS[by]).map(({ id, g }) => (
                <TableRow key={id}>
                  <TableCell><Link className="font-medium underline" prefetch={false} href={dashUrl(f, { field: id })}>{specialtyName(id)}</Link></TableCell>
                  <TableCell>{clinicOf(id)?.name}</TableCell>
                  {metrics.map(([m], i) => <TableCell key={m} className={`num text-right ${i === metrics.length - 1 ? "pr-0" : ""}`}>{count(g?.[m] ?? 0)}</TableCell>)}
                </TableRow>))}</tbody>
            </Table>
          </section>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">{count(total)} {total === 1 ? "registration" : "registrations"} to look at</h2>
            <p className="max-w-3xl text-sm text-muted-foreground">New and expanding are inferred from registry records, and a clinician is matched by phone number or address, so check before you call. <Link className="underline" href="/methodology#dashboard">How it works</Link></p>
            {total === 0 ? <Alert>Nothing matches{f.page > 1 ? " on this page" : ""}. Try a longer period, another state or all disciplines.</Alert> : (
              <Table className="min-w-[64rem]">
                <thead><TableRow>
                  <FeedHead f={f} id="who">Practice</FeedHead><FeedHead f={f} id="event">What happened</FeedHead><FeedHead f={f} id="npi">NPI type</FeedHead><FeedHead f={f} id="discipline">Discipline</FeedHead>
                  <FeedHead f={f} id="clinic">Clinic type</FeedHead><FeedHead f={f} id="city">City</FeedHead><FeedHead f={f} id="size" right>Practice size</FeedHead><FeedHead f={f} id="date" right end>Date</FeedHead>
                </TableRow></thead>
                <tbody>{feed.map((r) => <Row key={r.npi} r={r} recent={week !== null && r.happened > week} />)}</tbody>
              </Table>)}
            {last > 1 && <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
              {f.page > 1 && <Link className="underline" prefetch={false} href={dashUrl(f, { page: f.page - 1 })}>Previous</Link>}
              <span className="num text-muted-foreground">Page {f.page} of {count(last)}</span>
              {f.page < last && <Link className="underline" prefetch={false} href={dashUrl(f, { page: f.page + 1 })}>Next</Link>}
            </nav>}
          </section>
          <section className="space-y-2 text-sm">
            <h2 className="text-lg font-semibold">Work the full lists</h2>
            <p><Link className="underline" prefetch={false} href={`/prospects?${toQuery({ state: f.state, specialties: fields, kinds: ["new", "expanding"], period: f.days === "90" ? "90" : "30", size: "any", city: "", page: 1 })}`}>New and growing practices</Link>, with phone numbers, officials and a CSV download.</p>
            {known.length > 0 && <p><Link className="underline" prefetch={false} href={`/prospects/established?${owners}`}>Established practices that added clinicians</Link>, over the last 180 days.</p>}
          </section>
        </div>
      )}
    </div>
  );
}

const sum = (groups: Group[], k: Metric | `${Metric}Before`) => groups.reduce((n, g) => n + g[k], 0);

/** Every chosen discipline gets a row, including those with nothing new. */
function order(ids: string[], groups: Group[], by: GroupSort, dir: Dir) {
  const flip = dir === "asc" ? 1 : -1;
  return ids.map((id) => ({ id, g: groups.find((x) => x.specialty === id) })).sort((a, b) => {
    const names = specialtyName(a.id).localeCompare(specialtyName(b.id));
    if (by === "discipline") return flip * names;
    if (by === "clinic") return flip * (clinicOf(a.id)?.name ?? "").localeCompare(clinicOf(b.id)?.name ?? "") || names;
    return flip * ((a.g?.[by] ?? 0) - (b.g?.[by] ?? 0)) || names;
  });
}

function Pick({ id, label, value, wide = false, children }: { id: string; label: string; value: string; wide?: boolean; children: React.ReactNode }) {
  return <div className={`space-y-1.5 ${wide ? "lg:col-span-2" : ""}`}><Label htmlFor={id}>{label}</Label><NativeSelect id={id} name={id} defaultValue={value}>{children}</NativeSelect></div>;
}

function SortHead({ href, on, right, end, children }: { href: string; on: Dir | null; right?: boolean; end?: boolean; children: React.ReactNode }) {
  return (
    <TableHead aria-sort={on ? (on === "asc" ? "ascending" : "descending") : undefined} className={`${right ? "text-right" : ""} ${end ? "pr-0" : ""}`}>
      <Link href={href} prefetch={false} scroll={false} className={`whitespace-nowrap hover:underline ${on ? "text-foreground" : ""}`}>{children}<span aria-hidden="true">{on === "asc" ? " ↑" : on === "desc" ? " ↓" : ""}</span></Link>
    </TableHead>
  );
}
const other = (d: Dir): Dir => (d === "asc" ? "desc" : "asc");
type HeadProps = { f: DashFilters; right?: boolean; end?: boolean; children: React.ReactNode };
function FeedHead({ f, id, ...p }: HeadProps & { id: FeedSort }) {
  const on = f.sort === id ? f.dir : null;
  return <SortHead href={dashUrl(f, { sort: id, dir: on ? other(on) : FEED_SORTS[id] })} on={on} {...p} />;
}
function GroupHead({ f, by, id, ...p }: HeadProps & { id: GroupSort; by: GroupSort }) {
  const on = by === id ? (f.by === id ? f.bydir : GROUP_SORTS[id]) : null;
  return <SortHead href={dashUrl(f, { by: id, bydir: on ? other(on) : GROUP_SORTS[id], page: f.page })} on={on} {...p} />;
}

function Row({ r, recent }: { r: FeedRow; recent: boolean }) {
  const practice = r.type === 2 ? r.npi : r.practice_npi;
  return (
    <TableRow>
      <TableCell className="max-w-60">{practice ? <Link className="font-medium underline" prefetch={false} href={`/providers/${practice}`}>{r.name}</Link> : <span className="text-muted-foreground">No practice found</span>}</TableCell>
      <TableCell className="max-w-64"><span className="font-medium">{EVENT[r.event]}</span><span className="block text-muted-foreground">
        {r.type === 2 ? r.detail : <><Link className="num underline" prefetch={false} href={`/providers/${r.npi}`}>NPI {r.npi}</Link>{r.name && (r.sure ? ", same phone number" : ", same address only")}</>}</span></TableCell>
      <TableCell className="whitespace-nowrap">Type {r.type}</TableCell>
      <TableCell>{specialtyName(r.specialty)}</TableCell>
      <TableCell>{clinicOf(r.specialty)?.name}</TableCell>
      <TableCell>{r.city}, {r.state}</TableCell>
      <TableCell className="num text-right">{r.size === null ? "Unknown" : count(r.size)}</TableCell>
      <TableCell className="num whitespace-nowrap pr-0 text-right">{day(r.happened)}{recent && <span className="block text-muted-foreground">Latest week</span>}</TableCell>
    </TableRow>
  );
}
