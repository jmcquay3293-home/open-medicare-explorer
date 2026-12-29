import Link from "next/link";
import { Alert, count } from "@/components/coding-table";
import { FindBusiness } from "@/components/find";
import { FilterSelect } from "@/components/filter-select";
import { NpiType, PageHeader, Pager, Panel } from "@/components/ui/page";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { dashUrl, DAYS, FEED_SORTS, fieldsOf, GROUP_SORTS, MATCHED, NPI_TYPES, readDash, type DashFilters, type Dir, type FeedSort, type GroupSort } from "@/lib/dashboard/filters";
import { FEED_PAGE, getFeed, getGroups, getWeeks, type FeedRow, type Group, type WeekRow } from "@/lib/dashboard/queries";
import { OWNER_SPECIALTIES, ownerQuery, readOwnerFilters } from "@/lib/prospects/established-filters";
import { toQuery } from "@/lib/prospects/filters";
import { getRegistryDate } from "@/lib/prospects/queries";
import { CLINICS, clinicOf, SPECIALTIES, specialtyName } from "@/lib/prospects/specialties";
import { WeekBars } from "@/components/week-bars";
import { STATES } from "@/lib/states";

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const EVENT = { new: "Likely new practice", expanding: "Likely expanding", clinician: "New clinician" } as const;
const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const SHORT: Partial<Record<Metric, string>> = { fresh: "New", growing: "Expanding", people: "Clinicians", matched: "Matched" };
type Metric = "fresh" | "growing" | "people" | "matched";

export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const f = readDash(await searchParams);
  let groups: Group[] = [], feed: FeedRow[] = [], weeks: WeekRow[] = [], through: string | null = null, down = false;
  try { [groups, feed, weeks, through] = await Promise.all([getGroups(f), getFeed(f), getWeeks(f), getRegistryDate()]); } catch (e) {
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
    <div className="space-y-6">
      <PageHeader title="New practices and clinicians" actions={through && <p className="text-sm text-muted-foreground">Registry data through <span className="font-medium text-foreground">{day(through)}</span></p>}>Outpatient practices and clinicians that just registered for an NPI, updated every Tuesday.</PageHeader>
      <div role="group" aria-label="Filters" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <FilterSelect name="state" label="State" value={f.state}><option value="">All states</option>{STATES.map((s) => <option key={s}>{s}</option>)}</FilterSelect>
        <FilterSelect name="days" label="When" value={f.days}>{DAYS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</FilterSelect>
        <FilterSelect name="field" label="Discipline or clinic type" value={f.field}>
          <option value="">All disciplines</option>
          <optgroup label="Clinic type">{CLINICS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
          <optgroup label="Discipline">{SPECIALTIES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
        </FilterSelect>
        <FilterSelect name="npi" label="NPI type" value={f.npi}>{NPI_TYPES.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</FilterSelect>
        {f.npi !== "2" && <FilterSelect name="matched" label="Clinicians in the list" value={f.matched}>{MATCHED.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</FilterSelect>}
      </div>
      {down ? <Alert>The database is not responding. Please try again in a minute.</Alert> : !through ? <Alert>The registry has not been loaded yet.</Alert> : (
        <div className="space-y-6">
          <Panel aria-label="Totals"><dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border ${metrics.length > 2 ? "lg:grid-cols-4" : ""}`}>{metrics.map(([m, label]) => (
            <div key={m} className="bg-card px-4 py-3">
              <dt className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden className={m === "fresh" || m === "growing" ? "size-2 rounded-xs bg-practice" : "size-2 rounded-full bg-clinician"} />{label}</dt>
              <dd className="mt-1 text-3xl font-semibold tracking-tight">{count(sum(groups, m))}</dd>
              <dd className="num mt-0.5 text-xs text-muted-foreground">{m === "growing" && !comparable ? "No fair comparison yet" : `${count(sum(groups, `${m}Before`))} in the ${f.days} days before`}</dd>
            </div>))}</dl></Panel>
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-1">
              {f.npi !== "1" && <Chart title="Practices registered each week" note="New and expanding, last 13 weeks"><WeekBars label="Practices registered each week" color="var(--practice)" weeks={weeks.map((w) => ({ from: short(w.from), to: short(w.to), total: w.fresh + w.growing, parts: [["New", w.fresh], ["Expanding", w.growing]] }))} /></Chart>}
              {f.npi !== "2" && <Chart title="Clinicians registered each week" note="Last 13 weeks"><WeekBars label="Clinicians registered each week" color="var(--clinician)" weeks={weeks.map((w) => ({ from: short(w.from), to: short(w.to), total: w.people, parts: [["Clinicians", w.people], ["Matched to a practice", w.matched]] }))} /></Chart>}
            </div>
            <section className="min-w-0 space-y-2">
              <h2 className="text-base font-semibold">By discipline, {span}</h2>
              <Table className="min-w-[40rem]">
                <thead><TableRow>
                  <GroupHead f={f} by={by} id="discipline">Discipline</GroupHead><GroupHead f={f} by={by} id="clinic">Clinic type</GroupHead>
                  {metrics.map(([m, label]) => <GroupHead key={m} f={f} by={by} id={m} right>{SHORT[m] ?? label}</GroupHead>)}
                </TableRow></thead>
                <tbody>{order(fields, groups, by, f.by === by ? f.bydir : GROUP_SORTS[by]).map(({ id, g }) => (
                  <TableRow key={id}>
                    <TableCell><Link className="font-medium underline" prefetch={false} href={dashUrl(f, { field: id })}>{specialtyName(id)}</Link></TableCell>
                    <TableCell className="text-muted-foreground">{clinicOf(id)?.name}</TableCell>
                    {metrics.map(([m]) => <TableCell key={m} className={`num text-right ${g?.[m] ? "" : "text-muted-foreground"}`}>{count(g?.[m] ?? 0)}</TableCell>)}
                  </TableRow>))}</tbody>
              </Table>
            </section>
          </div>
          <section id="list" className="scroll-mt-20 space-y-3">
            <h2 className="text-base font-semibold">{count(total)} {total === 1 ? "registration" : "registrations"} to look at</h2>
            <p className="max-w-3xl text-sm text-muted-foreground">New and expanding are inferred from registry records, and a clinician is matched by phone number or address, so check before you call. <Link className="underline" href="/methodology#dashboard">How it works</Link></p>
            {total === 0 ? <Alert>Nothing matches{f.page > 1 ? " on this page" : ""}. Try a longer period, another state or all disciplines.</Alert> : (
              <Table className="min-w-[64rem]">
                <thead><TableRow>
                  <FeedHead f={f} id="who">Practice</FeedHead><FeedHead f={f} id="event">What happened</FeedHead><FeedHead f={f} id="npi">NPI type</FeedHead><FeedHead f={f} id="discipline">Discipline</FeedHead>
                  <FeedHead f={f} id="clinic">Clinic type</FeedHead><FeedHead f={f} id="city">City</FeedHead><FeedHead f={f} id="size" right>Practice size</FeedHead><FeedHead f={f} id="date" right>Date</FeedHead>
                </TableRow></thead>
                <tbody>{feed.map((r) => <Row key={r.npi} r={r} recent={week !== null && r.happened > week} />)}</tbody>
              </Table>)}
            <Pager page={f.page} last={last} href={(page) => `${dashUrl(f, { page })}#list`} />
          </section>
          <section className="space-y-2 text-sm">
            <h2 className="text-base font-semibold">Work the full lists</h2>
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

function Chart({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return <Panel className="p-4"><h2 className="text-sm font-semibold">{title}</h2><p className="mb-2 text-xs text-muted-foreground">{note}</p>{children}</Panel>;
}

function SortHead({ href, on, right, children }: { href: string; on: Dir | null; right?: boolean; children: React.ReactNode }) {
  return (
    <TableHead aria-sort={on ? (on === "asc" ? "ascending" : "descending") : undefined} className={`${right ? "text-right" : ""}`}>
      <Link href={href} prefetch={false} scroll={false} className={`whitespace-nowrap hover:underline ${on ? "text-foreground" : ""}`}>{children}<span aria-hidden="true">{on === "asc" ? " ↑" : on === "desc" ? " ↓" : ""}</span></Link>
    </TableHead>
  );
}
const other = (d: Dir): Dir => (d === "asc" ? "desc" : "asc");
type HeadProps = { f: DashFilters; right?: boolean; children: React.ReactNode };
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
      <TableCell className="max-w-60">{practice ? <><Link className="font-medium underline" prefetch={false} href={`/providers/${practice}`}>{r.name}</Link><FindBusiness className="mt-0.5 flex" name={r.name} dba={r.dba} street={r.street} city={r.home_city} state={r.home_state} /></> : <span className="text-muted-foreground">No practice found</span>}</TableCell>
      <TableCell className="max-w-64"><span className="font-medium">{EVENT[r.event]}</span><span className="block text-muted-foreground">
        {r.type === 2 ? r.detail : <><Link className="num underline" prefetch={false} href={`/providers/${r.npi}`}>NPI {r.npi}</Link>{r.name && (r.sure ? ", same phone number" : ", same address only")}</>}</span></TableCell>
      <TableCell><NpiType type={r.type} /></TableCell>
      <TableCell>{specialtyName(r.specialty)}</TableCell>
      <TableCell>{clinicOf(r.specialty)?.name}</TableCell>
      <TableCell>{r.city}, {r.state}</TableCell>
      <TableCell className="num text-right">{r.size === null ? "Unknown" : count(r.size)}</TableCell>
      <TableCell className="num whitespace-nowrap text-right">{day(r.happened)}{recent && <span className="block text-muted-foreground">Latest week</span>}</TableCell>
    </TableRow>
  );
}
