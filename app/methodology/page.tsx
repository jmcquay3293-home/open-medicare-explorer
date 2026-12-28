import type { Metadata } from "next";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { getSyncRows, type SyncRow } from "@/lib/queries";

export const metadata: Metadata = { title: "Methodology" };
export const dynamic = "force-dynamic";

const H = ({ children }: { children: React.ReactNode }) => <h2 className="text-lg font-semibold">{children}</h2>;

export default async function Methodology() {
  let rows: SyncRow[] | null = null;
  try { rows = await getSyncRows(); } catch (e) { console.error("methodology failed", e); }
  return (
    <div className="max-w-3xl space-y-8 leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">Methodology</h1>
      <section className="space-y-3">
        <H>Data loaded now</H>
        {rows && rows.length > 0 ? (
          <Table>
            <thead><TableRow><TableHead>Dataset</TableHead><TableHead>Release</TableHead><TableHead className="text-right">Rows</TableHead><TableHead className="pr-0 text-right">Loaded</TableHead></TableRow></thead>
            <tbody>{rows.map((r) => (
              <TableRow key={r.dataset_name}>
                <TableCell>{r.source_url ? <a className="underline" href={r.source_url}>{r.dataset_name}</a> : r.dataset_name}</TableCell>
                <TableCell>{r.source_version}</TableCell>
                <TableCell className="num text-right">{r.row_count?.toLocaleString("en-US")}</TableCell>
                <TableCell className="num pr-0 text-right">{r.last_updated_at?.toLocaleDateString("en-US", { timeZone: "America/New_York" })}</TableCell>
              </TableRow>))}</tbody>
          </Table>
        ) : <p>{rows ? "No data has been loaded yet." : "The database is not responding right now."}</p>}
      </section>
      <section className="space-y-3">
        <H>Payment formula</H>
        <p className="overflow-x-auto rounded-md bg-muted p-4 font-mono text-sm">Allowed = (Work RVU × Work GPCI + PE RVU × PE GPCI + MP RVU × MP GPCI) × Conversion factor</p>
        <p>RVUs measure the resources a service takes. GPCIs adjust them for local costs. The conversion factor turns the total into dollars. The calculator uses exact decimal arithmetic and rounds once, to the cent. No AI is involved.</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Place of service.</strong> Practice expense is usually lower in a facility, because the hospital or surgery center bills its own fee.</li>
          <li><strong>Two conversion factors.</strong> Since 2026, clinicians who qualify through an advanced payment model have a slightly higher rate.</li>
          <li><strong>January to March 2027.</strong> A law signed December 12, 2026 (H.R. 1520) raised rates by 2.365%, or 1.864% for qualifying participants, through March 31. The CMS file loaded here already includes the increase.</li>
          <li><strong>Work GPCI floor.</strong> While the law sets a floor of 1.0, a lower published index is raised to it.</li>
          <li><strong>Imaging cap.</strong> Some imaging is paid at the lower of the formula and the hospital outpatient rate. The cap uses the outpatient RVUs in the CMS file.</li>
          <li><strong>Codes without a price.</strong> Only status A, R and T codes are priced by this formula. About 1,000 of those have no RVUs, so regional contractors price them. For every code without a price, the page explains why instead of showing $0.</li>
        </ul>
      </section>
      <section className="space-y-3">
        <H>How the prices were checked</H>
        <p>On December 28, 2026, the calculator&apos;s prices were compared with the ones CMS publishes for every priced code, in all 109 payment areas, in both settings and at both conversion factors. All 4,230,944 prices for January 2027 matched to the cent. For 2026, 4,135,024 of 4,141,564 matched. The rest belong to 15 codes that CMS lists differently in its January 2026 price file and the October 2026 file used here.</p>
      </section>
      <section className="space-y-3">
        <H>Denial rate</H>
        <p className="overflow-x-auto rounded-md bg-muted p-4 font-mono text-sm">Denial rate = Services denied ÷ Services submitted</p>
        <p>The counts come from CMS&apos;s national Physician/Supplier Procedure Summary for Original Medicare. CMS hides counts of 10 or fewer. Hidden counts are never treated as zero: the low end of the range assumes hidden denials are 0, and the high end assumes each is as large as it could be, up to 10.</p>
        <p>Some groups are so small that CMS hides their volume too. They are left out completely, so the range describes the services counted, not every service billed.</p>
        <p>These are services, not claims. A denied service may be resubmitted and paid, and the data does not give the reason for denial. Some denials are expected: providers use modifier GY to bill services they know Medicare never covers, often so another insurer will pay.</p>
      </section>
      <section className="space-y-3">
        <H>What is not included</H>
        <p>Medicare Advantage rates, sequestration, the deductible, quality program adjustments, reductions for multiple procedures, assistant-surgeon and similar modifiers, anesthesia pricing, reduced rates for some clinicians (85% for nurse practitioners and physician assistants), and lower therapy payments when several therapy services share a day or an assistant provides the care. ZIP codes are matched with the January 2027 file for both periods. CMS needs the full ZIP+4 for 584 of them, and the calculator warns you when you enter one.</p>
      </section>
    </div>
  );
}
