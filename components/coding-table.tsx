import Link from "next/link";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import type { Profession } from "@/lib/coding/professions";
import { standing, type Mix, type PeerRow } from "@/lib/coding/stats";

export const count = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
export const pct = (n: number) => (n > 0 && n < 0.001 ? "<0.1%" : `${(n * 100).toFixed(1)}%`);
export const Alert = ({ children }: { children: React.ReactNode }) => <p role="alert" className="rounded-md bg-warning p-4 text-warning-foreground">{children}</p>;

/** The shaded band is the middle 80% of peers, the line is their median, the dot is this one. */
function Strip({ value, range, max }: { value: number; range: PeerRow["share"]; max: number }) {
  const at = (n: number) => `${Math.min(100, (n / max) * 100)}%`;
  return (
    <span aria-hidden className="relative block h-4 w-36">
      <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
      <span className="absolute top-1 h-2 rounded-sm bg-input" style={{ left: at(range[0]), width: `calc(${at(range[2])} - ${at(range[0])})`, minWidth: 2 }} />
      <span className="absolute top-0.5 h-3 w-0.5 bg-muted-foreground" style={{ left: at(range[1]) }} />
      <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-card bg-primary" style={{ left: at(value) }} />
    </span>
  );
}

const WORDS = { low: "Lower than usual", usual: "Usual range", high: "Higher than usual" };

interface TableProps { mix: Mix; peers: PeerRow[]; names: Map<string, string> }

/** One clinician against the spread of single clinicians. */
export function CodingTable({ mix, peers, names }: TableProps) {
  const by = new Map(peers.map((p) => [p.code, p]));
  const max = Math.max(...mix.codes.map((c) => Math.max(c.share, by.get(c.code)?.share[2] ?? 0)), 0.01);
  return (
    <Table className="num mt-4 min-w-[60rem]">
      <thead><TableRow>
        <TableHead>Code</TableHead><TableHead className="text-right">Services</TableHead><TableHead className="text-right">Share of services</TableHead>
        <TableHead>Against peers</TableHead><TableHead className="text-right">Peers, 10th to 90th percentile</TableHead><TableHead className="text-right">Per patient day</TableHead><TableHead className="text-right">Peers per day</TableHead><TableHead className="pr-0 text-right">Peers with this code</TableHead>
      </TableRow></thead>
      <tbody>{mix.codes.map((c) => {
        const p = by.get(c.code);
        return (
          <TableRow key={c.code}>
            <CodeCell code={c.code} names={names} />
            <TableCell className="text-right">{count(c.services)}</TableCell>
            <TableCell className="text-right">{pct(c.share)}</TableCell>
            <TableCell>{p ? <><Strip value={c.share} range={p.share} max={max} /><span className={standing(c.share, p.share) === "usual" ? "text-muted-foreground" : "font-medium"}>{WORDS[standing(c.share, p.share)]}</span></> : <span className="text-muted-foreground">Too few peers</span>}</TableCell>
            <TableCell className="text-right">{p && `${pct(p.share[0])} to ${pct(p.share[2])}`}</TableCell>
            <TableCell className="text-right">{c.perDay.toFixed(2)}</TableCell>
            <TableCell className="text-right">{p && `${p.perDay[0].toFixed(2)} to ${p.perDay[2].toFixed(2)}`}</TableCell>
            <TableCell className="pr-0 text-right">{p && pct(p.billers / p.peers)}</TableCell>
          </TableRow>
        );
      })}</tbody>
    </Table>
  );
}

/** A group against all peers added together. A range of single clinicians would not be a fair test for a team. */
export function GroupTable({ mix, peers, names, team }: TableProps & { team: number }) {
  const by = new Map(peers.map((p) => [p.code, p]));
  return (
    <Table className="num mt-4 min-w-[52rem]">
      <thead><TableRow>
        <TableHead>Code</TableHead><TableHead className="text-right">Services</TableHead><TableHead className="text-right">Share here</TableHead><TableHead className="text-right">Share for all peers</TableHead><TableHead className="text-right">Difference, points</TableHead>
        <TableHead className="text-right">Clinicians here with this code</TableHead><TableHead className="text-right">Peers with this code</TableHead><TableHead className="pr-0 text-right">Per patient day</TableHead>
      </TableRow></thead>
      <tbody>{mix.codes.map((c) => {
        const p = by.get(c.code), all = p && p.services / p.totalServices, gap = all === undefined ? null : (c.share - all) * 100;
        return (
          <TableRow key={c.code}>
            <CodeCell code={c.code} names={names} />
            <TableCell className="text-right">{count(c.services)}</TableCell>
            <TableCell className="text-right">{pct(c.share)}</TableCell>
            <TableCell className="text-right">{all === undefined ? <span className="text-muted-foreground">Too few peers</span> : pct(all)}</TableCell>
            <TableCell className={`text-right ${gap !== null && Math.abs(gap) >= 5 ? "font-medium" : ""}`}>{gap === null ? "" : Math.abs(gap) < 0.05 ? "0.0" : `${gap > 0 ? "+" : "−"}${Math.abs(gap).toFixed(1)}`}</TableCell>
            <TableCell className="text-right">{pct(c.clinicians / team)}</TableCell>
            <TableCell className="text-right">{p && pct(p.billers / p.peers)}</TableCell>
            <TableCell className="pr-0 text-right">{c.perDay.toFixed(2)}</TableCell>
          </TableRow>
        );
      })}</tbody>
    </Table>
  );
}

const CodeCell = ({ code, names }: { code: string; names: Map<string, string> }) => (
  <TableCell className="max-w-56"><Link href={`/calculator?code=${code}`} prefetch={false} className="font-medium underline">{code}</Link> <span className="text-muted-foreground">{names.get(code)}</span></TableCell>
);

export function PeerNote({ rows, state, name, href, chart }: { rows: PeerRow[]; state: string; name: string; chart?: boolean; href: { state: string; us: string } | null }) {
  return (
    <p className="text-sm text-muted-foreground">
      Peers are the {count(rows[0]?.peers ?? 0)} {name} with billing on file {state ? `in ${state}` : "nationwide"}.
      {href && <> Compare with <Link className="underline" prefetch={false} href={state ? href.us : href.state}>{state ? "the whole country" : "the state"}</Link>.</>}
      {chart && " In the chart, the band is the middle 80% of peers who have the code on file, the line is their median, and the dot is this result."}
    </p>
  );
}

/** Codes at least a quarter of peers have on file, but this one does not. */
export function Missing({ mix, peers, names }: { mix: Mix; peers: PeerRow[]; names: Map<string, string> }) {
  const have = new Set(mix.codes.map((c) => c.code));
  const gone = peers.filter((p) => !have.has(p.code) && p.billers / p.peers >= 0.25);
  if (gone.length === 0) return null;
  return (
    <div className="mt-6 max-w-3xl text-sm"><h3 className="font-semibold">Common codes not on file</h3>
      <p className="mt-1 text-muted-foreground">Each was either not billed, or went to 10 or fewer patients per clinician and setting. CMS does not say which.</p>
      <ul className="num mt-2 space-y-1">{gone.map((p) => <li key={p.code}><span className="font-medium">{p.code}</span> {names.get(p.code)}, on file for {pct(p.billers / p.peers)} of peers</li>)}</ul></div>
  );
}
export const missingCodes = (peers: PeerRow[]) => peers.filter((p) => p.billers / p.peers >= 0.25).map((p) => p.code);

const LIMITS: Record<Profession["kind"], string> = {
  therapy: "Original Medicare office and private practice billing only. Therapy billed by nursing homes, hospitals and home health agencies is not here.",
  physician: "Original Medicare only. Work a physician does in a hospital is included, but the hospital's own charges are not. Nurse practitioners and PAs are shown apart, because CMS does not state their specialty.",
  advanced: "Original Medicare only. CMS gives nurse practitioners and PAs no specialty, so theirs comes from the physicians in the group they bill through. Visits billed under a physician's NPI (\"incident to\") count for the physician, not here.",
  facility: "Original Medicare only. These are the centers' own charges. The surgeons bill separately.",
};
export function Cautions({ group, kind }: { group?: boolean; kind: Profession["kind"] }) {
  return (
    <div className="max-w-3xl space-y-1 text-sm text-muted-foreground">
      <p>This shows what was billed, not whether it was right. A specialty caseload, such as hand therapy or sports medicine, can look unusual and be correct.</p>
      <p>{LIMITS[kind]} Medicare Advantage, modifiers and services given to 10 or fewer patients are missing too.</p>
      {group && <p>CMS lists billing under the clinician, not the group. These totals are an estimate built from CMS&apos;s record of who assigned their billing to whom.</p>}
    </div>
  );
}
