import type { Metadata } from "next";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { MIN_AGREEMENT, MIN_BILLERS } from "@/lib/coding/stats";
import { getSyncRows, type SyncRow } from "@/lib/queries";

export const metadata: Metadata = { title: "Methodology" };
export const dynamic = "force-dynamic";

const H = ({ children }: { children: React.ReactNode }) => <h2 className="text-base font-semibold">{children}</h2>;

export default async function Methodology() {
  let rows: SyncRow[] | null = null;
  try { rows = await getSyncRows(); } catch (e) { console.error("methodology failed", e); }
  return (
    <div className="max-w-3xl space-y-6 leading-relaxed">
      <h1 className="text-xl font-semibold tracking-tight">Methodology</h1>
      <section className="space-y-3">
        <H>Data loaded now</H>
        {rows && rows.length > 0 ? (
          <Table>
            <thead><TableRow><TableHead>Dataset</TableHead><TableHead>Release</TableHead><TableHead className="text-right">Rows</TableHead><TableHead className="text-right">Loaded</TableHead></TableRow></thead>
            <tbody>{rows.map((r) => (
              <TableRow key={r.dataset_name}>
                <TableCell>{r.source_url ? <a className="underline" href={r.source_url}>{r.dataset_name}</a> : r.dataset_name}</TableCell>
                <TableCell>{r.source_version}</TableCell>
                <TableCell className="num text-right">{r.row_count?.toLocaleString("en-US") ?? "Live"}</TableCell>
                <TableCell className="num text-right">{r.last_updated_at?.toLocaleDateString("en-US", { timeZone: "America/New_York" }) ?? "On request"}</TableCell>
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
        <H>Provider comparison</H>
        <p>Provider profiles come live from the NPPES registry. Billing comes live from CMS&apos;s Medicare Physician &amp; Other Practitioners data, which currently covers 2024.</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Same-year rates.</strong> A provider&apos;s 2024 average is compared with the 2024 fee schedule, not today&apos;s. Medicare&apos;s rate rose from $32.7442 to $33.2875 per RVU on March 9, 2024, so the expected amount is a range. An average within 1% of the range counts as a match.</li>
          <li><strong>Location.</strong> The payment area comes from the ZIP code in the billing data. If the average does not fit there, it is checked against the other practice locations in the registry, and against the span between them.</li>
          <li><strong>Scans and tests.</strong> Many have a professional part (26, the reading) and a technical part (TC, the equipment and staff). In a facility, the average is compared with the professional part only, because Medicare pays the facility for the rest.</li>
          <li><strong>Same-day reductions.</strong> Medicare pays less when some services share a day. For therapy, the practice expense is halved after the first unit. For imaging, later scans get 95% of the professional part and 50% of the technical part. Other surgery is paid at 50%, and some heart and eye tests at 75% or 80% of the technical part. A lower average is marked as fitting only when the rule for that code could explain it. That shows it is possible, not that it happened.</li>
          <li><strong>Profession.</strong> The expected amount is 85% of the fee schedule for nurse practitioners, physician assistants, clinical nurse specialists and dietitians, and 75% for clinical social workers, counselors and marriage and family therapists. It is another 5% lower for providers who do not participate in Medicare.</li>
          <li><strong>Missing services.</strong> CMS leaves out any service a provider gave to 10 or fewer Medicare patients, so totals run low. Medicare Advantage and private insurance are not in this data.</li>
          <li><strong>A difference is not an error.</strong> The data does not show modifiers. Assistants, both-sides procedures and visits shared between a doctor and a nurse practitioner all move the average.</li>
          <li><strong>Denials.</strong> The denial rate is national for the code. CMS does not publish denials for individual providers.</li>
        </ul>
      </section>
      <section className="space-y-3">
        <H>Coding patterns</H>
        <p>These pages cover therapists, audiologists, dietitians, podiatrists, orthopedic surgeons, family physicians, cardiologists, gastroenterologists, urologists and surgery centers. Cardiology includes interventional, electrophysiology and heart failure specialists. Medicare has no urgent care specialty. The numbers come from the same 2024 billing data as the provider pages.</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Share of services.</strong> A code&apos;s services divided by all of the clinician&apos;s services on file, drugs excluded. Timed therapy codes count one service per 15-minute unit, and other codes count one per session, so a share is not a share of time.</li>
          <li><strong>Search by code.</strong> A practice&apos;s share is the chosen codes divided by everything its counted clinicians billed in the chosen specialty and state. A code missing from a practice may have been billed for 10 or fewer patients, so “only these codes” means the only ones on file.</li>
          <li><strong>Trends.</strong> Yearly lines use CMS&apos;s 2019 to 2024 releases. A practice&apos;s trend follows only the clinicians who billed in every year shown, so hiring and departures cannot look like a change in coding. It starts at the earliest year that still keeps at least half of the clinicians counted in 2024. Some of them may have worked elsewhere before. The other view rebuilds the actual team for each year from CMS&apos;s group lists of that time, which start in January 2022, using the same rules as for 2024.</li>
          <li><strong>Per patient day.</strong> Services divided by patient days. One patient seen on one day is one patient day.</li>
          <li><strong>Peer ranges.</strong> The 10th to 90th percentile of individual clinicians in the same profession who have that code on file. A code needs at least {MIN_BILLERS} such clinicians. State peers are used when a state has at least 50 clinicians, otherwise national ones. By design, about 1 in 5 of them falls outside the range.</li>
          <li><strong>Groups.</strong> CMS lists billing under the clinician. Groups are linked through CMS&apos;s January 2024 and January 2025 lists of who assigned their billing to whom. Those lists leave some links out, but they also give each clinician&apos;s total number of groups. A clinician counts toward a group only when it is the only one listed, the count agrees, and the group is enrolled in a state where the clinician bills.</li>
          <li><strong>Filling gaps.</strong> For clinicians those lists never mention, CMS&apos;s complete April 2026 enrollment file is used, but only if it names the same group for at least {MIN_AGREEMENT * 100}% of clinicians whose 2024 group is certain. Each practice page says how many of its clinicians were counted that way.</li>
          <li><strong>Unclear clinicians.</strong> Everyone else with a group is left out of group totals instead of being guessed at or split. The practice ranking shows how high each total would go if all of its unclear clinicians&apos; services belonged to it.</li>
          <li><strong>Group comparison.</strong> A group&apos;s share is compared with all peers added together, because a range of single clinicians would not be a fair test for a team.</li>
          <li><strong>Group NPIs.</strong> These come from the April 2026 enrollment file, so groups that closed before then may have none.</li>
          <li><strong>What is missing.</strong> Therapy billed by nursing homes, hospitals, rehabilitation agencies and home health agencies is not in this data. Neither are modifiers for individual clinicians. Visits billed under a physician&apos;s NPI count for the physician, even when a nurse practitioner or PA gave them.</li>
          <li><strong>Nurse practitioners and PAs.</strong> CMS gives them no specialty. Theirs is taken from the groups they bill through: the specialty of over half of each group&apos;s enrolled physicians in April 2026. When that is mixed, not one we cover, or differs between their groups, they are listed under other or mixed groups. A PA&apos;s group can come from an employment record, because PAs could not assign their billing until 2022.</li>
        </ul>
      </section>
      <section id="dashboard" className="space-y-3">
        <H>Dashboard</H>
        <p>The home page counts registrations in the national NPI registry over the period you pick, back from the date of the latest file. New and expanding practices (Type 2 NPIs) are decided as described under Prospects.</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>New clinicians.</strong> Type 1 NPIs in the disciplines listed. Most are recent graduates, because an NPI is kept for life. Nurse practitioners and PAs are not included, because the registry does not give their field.</li>
          <li><strong>Matched to a practice.</strong> The clinician registered the same phone number, or failing that the same street address, as one practice in their field and no other. When several practices share the phone number, the address has to pick out one. An address match alone is weaker, because it can be a neighbor in the same building. Two different suites never match. In a December 2026 check of 20 matches, all 10 made by phone were right and most of the 10 made by address could not be confirmed, so the totals and the list count phone matches only unless you choose otherwise. Matches to hospitals, universities, nursing homes and similar organizations are left out unless you list everyone.</li>
          <li><strong>Comparisons.</strong> Each total sits next to the same number of days just before it. Added locations were first tracked on December 27, 2026, so expanding practices get no comparison until both periods fall after that date, and the weekly chart leaves added locations out.</li>
          <li><strong>Practice size.</strong> For a new or expanding practice, the owner size described under Prospects. For a clinician&apos;s practice, the clinicians counted under Established practices.</li>
          <li><strong>Privacy.</strong> Many clinicians register a home address, so the list shows only an NPI, a city and the matched practice.</li>
        </ul>
      </section>
      <section className="space-y-3">
        <H>Prospects</H>
        <p>This list comes from the national NPI registry (NPPES): organizations registered since January 1, 2025, by their main specialty. Physical therapy includes clinics registered as rehabilitation centers. It is rebuilt every week from CMS&apos;s monthly file and the weekly files since.</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Likely new.</strong> No earlier registration has the same legal name in that state, the same official or the same phone number. An owner who registers several sites within a year also lands here, because that is a new owner.</li>
          <li><strong>Likely expanding.</strong> A registration at least a year older matches, at a different address, or an existing practice added a location. Added locations are tracked only from the first weekly update after this page launched.</li>
          <li><strong>Likely paperwork.</strong> An earlier registration matches at the same street address, or already lists that address as one of its locations. That usually means a new tax ID, a sale or a second billing entity. It also covers a phone number that a clinician in the same field had already listed over a year before, or an address where three or more had, which points to an existing practice with a new company.</li>
          <li><strong>Unlikely a clinic.</strong> Urgent care registrations whose name does not describe a clinic, such as supply, billing or trading companies. They rose from about 20 urgent care registrations a month in 2025 to over 200 in December 2026. They are hidden unless you tick them.</li>
          <li><strong>Larger organization.</strong> Ten or more linked registrations, or a name like a hospital, health system, public agency, nursing home or senior care.</li>
          <li><strong>Officials.</strong> A match on an official needs the same phone number, or the same name, state and specialty. Two people can still share a name.</li>
          <li><strong>Chains can be missed.</strong> A chain that registers each location under its own company, official and phone number looks like separate new practices here.</li>
          <li><strong>Owner size.</strong> The larger of two counts, across every registration with the same legal name in the state, the same phone number, or the same official and official&apos;s phone. A match on an official&apos;s name alone is shown as possible and not counted.</li>
          <li><strong>Address count.</strong> Clinicians of the same specialty whose own registration lists one of the owner&apos;s street addresses, ignoring the suite. In a medical building, some belong to other practices.</li>
          <li><strong>Medicare count.</strong> Clinicians in the specialties above that CMS&apos;s 2024 to 2026 records tie to the owner&apos;s practices. Some have since left, and some also work elsewhere.</li>
          <li><strong>Unknown size.</strong> Nobody is on file yet, or there is one person and a possible second practice. Unknown is never treated as solo.</li>
          <li><strong>Limits.</strong> Registration can come months before opening or long after. The registry does not say how big a practice is, whether it is open, or what software it uses.</li>
        </ul>
      </section>
      <section className="space-y-3">
        <H>Established practices</H>
        <p>This list groups Medicare billing groups by owner, so one owner is one row however many offices it has. Groups are joined when they share a registration, the same legal name in one state, the same official and phone number, or the same practice phone plus the same official or brand name. Hospitals are joined by name only. An owner that uses different names, officials and phones can still appear more than once.</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Clinicians.</strong> People CMS&apos;s 2024 to 2026 records tie to the owner who billed Medicare in 2024, in the specialties we load. Some have left, and some also work elsewhere. Nurse practitioners and PAs count toward size but not as a separate specialty. Other physician specialties are not counted, so a multi-specialty clinic is larger than it looks. Owners with fewer than three are left out, and so are therapy practices with fewer than three therapists.</li>
          <li><strong>Rankings.</strong> “Best match” puts practices with more signals first. For therapy those are two or more offices and a new registration that looks like an expansion, then the number of offices. For other practices they are Medicare volume in the top half for their specialty and an expansion, then total volume, because a physician practice can bill a great deal from one office. Volume also has two rankings of its own: the total, which favors large practices, and the amount per clinician, which favors busy ones. Both count only clinicians who bill nowhere else, and the second needs at least two of them. Therapy services are mostly 15-minute units, not visits. No ranking shows need: nothing here covers denials, billing problems or the software in use.</li>
          <li><strong>Offices.</strong> Different street addresses the owner registered, plus addresses that at least two of its clinicians give as their workplace, when they bill nowhere else and no other practice registered that address. Addresses only one clinician gives are shown as possible, because they can be a home or an old job. Closed offices can linger. The state filter uses the counted addresses.</li>
          <li><strong>Recently added clinicians.</strong> People in the practice&apos;s field whose NPI is under 180 days old and whose registration gives the practice&apos;s own phone number. Those who share only its address are shown as possible, unless another practice registered that address too. It can mean hiring or a replacement. Experienced hires are missed, because they already had an NPI, and so are nurse practitioners, PAs and anyone who registered a home or school address.</li>
          <li><strong>Type.</strong> Taken from the registration, or from the name when that is unclear. Hospital ownership is caught only when a name shows it.</li>
          <li><strong>Athelas customers.</strong> Matched by name against the customers on Athelas&apos;s case-studies page in December 2026. Most customers are not named there.</li>
        </ul>
      </section>
      <section className="space-y-3">
        <H>What is not included</H>
        <p>Medicare Advantage rates, sequestration, the deductible, quality program adjustments, reductions for multiple procedures, assistant-surgeon and similar modifiers, anesthesia pricing, reduced rates for some clinicians (85% for nurse practitioners and physician assistants), and lower therapy payments when several therapy services share a day or an assistant provides the care. ZIP codes are matched with the January 2027 file for both periods. CMS needs the full ZIP+4 for 584 of them, and the calculator warns you when you enter one.</p>
      </section>
    </div>
  );
}
