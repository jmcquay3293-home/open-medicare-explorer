import { count, pct } from "@/components/coding-table";
import { TrendChart } from "@/components/trend-chart";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import type { Mix } from "@/lib/coding/stats";

const LINES = 6, ROWS = 12;

/** Share of services by year. `team` is set for a practice: how many clinicians are followed back. */
export function Trend({ years, names, team }: { years: { year: number; mix: Mix | null; clinicians: number }[]; names: Map<string, string>; team?: number }) {
  const first = years.findIndex((y) => !y.mix || y.mix.services > 0), shown = first < 0 ? [] : years.slice(first);
  if (shown.filter((y) => y.mix && y.mix.services > 0).length < 2) return null;
  const peak = new Map<string, number>();
  for (const y of shown) for (const c of y.mix?.codes ?? []) peak.set(c.code, Math.max(peak.get(c.code) ?? 0, c.share));
  const series = [...peak].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, ROWS)
    .map(([code]) => ({ code, name: names.get(code) ?? "", values: shown.map((y) => y.mix?.codes.find((c) => c.code === code)?.share ?? null) }));
  const end = (i: number) => (i === shown.length - 1 ? "pr-0" : ""), missing = shown.filter((y) => !y.mix).map((y) => y.year);
  return (
    <section aria-labelledby="trend">
      <h2 id="trend" className="text-lg font-semibold">Code mix by year</h2>
      <p className="max-w-3xl text-sm text-muted-foreground">
        {team !== undefined && <>This follows the {count(team)} {team === 1 ? "clinician" : "clinicians"} counted for this practice in 2024 back in time. In earlier years some worked elsewhere, and people who have left are not included. </>}
        Share of all services, drugs left out. A gap means the code was not billed, or went to 10 or fewer patients{team === undefined ? "" : " per clinician"}.
        {missing.length > 0 && ` Medicare did not answer for ${missing.join(", ")}.`}
      </p>
      <TrendChart years={shown.map((y) => y.year)} series={series.slice(0, LINES)} />
      <Table className="num mt-6 min-w-[36rem]">
        <thead><TableRow><TableHead>Code</TableHead>{shown.map((y, i) => <TableHead key={y.year} className={`text-right ${end(i)}`}>{y.year}</TableHead>)}</TableRow></thead>
        <tbody>
          {series.map((s) => <TableRow key={s.code}><TableCell className="max-w-56"><span className="font-medium">{s.code}</span> <span className="text-muted-foreground">{s.name}</span></TableCell>{shown.map((y, i) => (
            <TableCell key={y.year} className={`text-right ${end(i)}`}>{!y.mix ? "No answer" : s.values[i] === null ? "–" : pct(s.values[i])}</TableCell>))}</TableRow>)}
          <TableRow><TableCell className="text-muted-foreground">All services</TableCell>{shown.map((y, i) => <TableCell key={y.year} className={`text-right text-muted-foreground ${end(i)}`}>{y.mix ? count(y.mix.services) : "No answer"}</TableCell>)}</TableRow>
          {team !== undefined && <TableRow><TableCell className="text-muted-foreground">Clinicians with billing</TableCell>{shown.map((y, i) => <TableCell key={y.year} className={`text-right text-muted-foreground ${end(i)}`}>{y.mix ? count(y.clinicians) : "No answer"}</TableCell>)}</TableRow>}
        </tbody>
      </Table>
    </section>
  );
}
