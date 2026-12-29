import type { Metadata } from "next";
import Form from "next/form";
import { SubmitButton } from "@/components/submit-button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { loadCalculator, readForm, type CalculatorForm, type CalculatorPage, type CalculatorResult } from "@/lib/calculator";
import type { Release } from "@/lib/queries";

export const metadata: Metadata = { title: "Calculator" };
export const dynamic = "force-dynamic";

const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const money = (s: string) => `$${Number(s).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const period = (r: Release) => `${day(r.effective_from)} to ${day(r.effective_to)}`;

export default async function CalculatorRoute({ searchParams }: PageProps<"/calculator">) {
  const form = readForm(await searchParams);
  let data: CalculatorPage | null = null;
  try {
    data = await loadCalculator(form);
  } catch (e) {
    console.error("calculator failed", e);
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">What does Medicare pay for this code?</h1>
        <p className="mt-1 max-w-2xl text-muted-foreground">Enter a CPT or HCPCS code to see the allowed amount, the math behind it, and how often Medicare denies it nationally.</p>
        <p className="mt-2 text-xs text-muted-foreground">CPT copyright 2025, 2026 American Medical Association. All rights reserved.</p>
      </div>
      {data && data.releases.length > 0 ? (
        <>
          {data.outdated && <p role="alert" className="rounded-md bg-warning p-4 text-warning-foreground">These rates ended on {day(data.releases.at(-1)!.effective_to)}. Newer Medicare rates have not been loaded yet, so today&apos;s prices may differ.</p>}
          <CalculatorFields form={form} data={data} />
          <div aria-live="polite">
            {data.error && <p role="alert" className="rounded-md bg-warning p-4 text-warning-foreground">{data.error}</p>}
            {data.result && <Result form={form} r={data.result} />}
          </div>
        </>
      ) : (
        <p role="alert" className="rounded-md bg-warning p-4 text-warning-foreground">
          {data ? "The Medicare fee schedule has not been loaded yet." : "The database is not responding. Please try again in a minute."}
        </p>
      )}
    </div>
  );
}

function CalculatorFields({ form, data }: { form: CalculatorForm; data: CalculatorPage }) {
  return (
    <Form action="/calculator" key={JSON.stringify(form)} className="grid gap-4 rounded-md border bg-card p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-6">
      <Field id="code" label="CPT or HCPCS code" className="lg:col-span-2">
        <Input id="code" name="code" defaultValue={form.code} placeholder="99213" maxLength={5} required autoComplete="off" autoCapitalize="characters" />
      </Field>
      <Field id="mod" label="Modifier (optional)" className="lg:col-span-2">
        <Input id="mod" name="mod" defaultValue={form.modifier} placeholder="26, TC or 50" maxLength={2} autoComplete="off" autoCapitalize="characters" />
      </Field>
      <Field id="pos" label="Place of service" className="lg:col-span-2">
        <NativeSelect id="pos" name="pos" defaultValue={form.pos}>
          <option value="office">Office (non-facility)</option>
          <option value="facility">Facility, such as a hospital</option>
        </NativeSelect>
      </Field>
      <Field id="zip" label="ZIP code of service" className="lg:col-span-2">
        <Input id="zip" name="zip" defaultValue={form.zip} placeholder="14609" maxLength={10} inputMode="numeric" autoComplete="off" />
      </Field>
      <Field id="loc" label="Or choose a locality" className="lg:col-span-2">
        <NativeSelect id="loc" name="loc" defaultValue={form.locality}>
          <option value="">National (no local adjustment)</option>
          {data.localities.map((l) => (
            <option key={`${l.carrier}-${l.locality}`} value={`${l.carrier}-${l.locality}`}>{l.state}: {l.locality_name}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="q" label="Date of service" className="lg:col-span-2">
        <NativeSelect id="q" name="q" defaultValue={data.release?.effective_quarter}>
          {data.releases.map((r) => <option key={r.source_version} value={r.effective_quarter}>{period(r)}</option>)}
        </NativeSelect>
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-4 sm:col-span-2 lg:col-span-6">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="qp" value="1" defaultChecked={form.qp} className="size-4 accent-primary" />
          Clinician is a qualifying APM participant (slightly higher rate)
        </label>
        <SubmitButton />
      </div>
    </Form>
  );
}

function Field({ id, label, className, children }: { id: string; label: string; className?: string; children: React.ReactNode }) {
  return <div className={`space-y-1.5 ${className ?? ""}`}><Label htmlFor={id}>{label}</Label>{children}</div>;
}

function Result({ form, r }: { form: CalculatorForm; r: CalculatorResult }) {
  const where = r.place ? `${r.place.locality_name}, ${r.place.state}` : "National, no local adjustment";
  const parts = r.payment && [
    { name: "Physician work", rvu: r.rvu.work_rvu, gpci: r.workGpci, adjusted: r.payment.workAdjusted },
    { name: form.pos === "facility" ? "Practice expense (facility)" : "Practice expense (office)", rvu: r.peRvu, gpci: r.place?.pe_gpci ?? "1.000", adjusted: r.payment.peAdjusted },
    { name: "Malpractice", rvu: r.rvu.mp_rvu, gpci: r.place?.mp_gpci ?? "1.000", adjusted: r.payment.mpAdjusted },
  ];
  const floored = r.place && r.workGpci !== r.place.work_gpci;
  return (
    <div className="space-y-8">
      <section aria-labelledby="amount">
        <h2 id="amount" className="text-lg font-semibold">
          {r.rvu.hcpcs_code}{form.modifier && `-${form.modifier}`} <span className="font-normal text-muted-foreground">{r.rvu.short_desc}</span>
        </h2>
        <p className="text-sm text-muted-foreground">{where}. Services {period(r.release)}.</p>
        {r.payment ? (
          <dl className="num mt-4 flex flex-wrap items-end gap-x-12 gap-y-4">
            <div><dt className="text-sm text-muted-foreground">Allowed amount</dt><dd className="text-4xl font-semibold tracking-tight">{money(r.payment.allowed)}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Medicare pays (80%)</dt><dd className="text-2xl">{money(r.payment.medicareShare)}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Patient or supplement (20%)</dt><dd className="text-2xl">{money(r.payment.patientShare)}</dd></div>
          </dl>
        ) : <p className="mt-4 rounded-md bg-warning p-4 text-warning-foreground">No fee schedule price. {r.notPriced}</p>}
        {r.notes.length > 0 && <ul className="mt-4 space-y-2 text-sm">{r.notes.map((n) => <li key={n} className="rounded-md bg-warning px-3 py-2 text-warning-foreground">{n}</li>)}</ul>}
      </section>

      {parts && r.payment && (
        <section aria-labelledby="math">
          <h2 id="math" className="text-lg font-semibold">How the amount is calculated</h2>
          <Table className="num mt-2">
            <thead><TableRow><TableHead>Part</TableHead><TableHead className="text-right">RVU</TableHead><TableHead className="text-right">× Local index (GPCI)</TableHead><TableHead className="pr-0 text-right">Adjusted RVU</TableHead></TableRow></thead>
            <tbody>
              {parts.map((p) => (
                <TableRow key={p.name}><TableCell>{p.name}</TableCell><TableCell className="text-right">{p.rvu}</TableCell><TableCell className="text-right">{p.gpci}</TableCell><TableCell className="pr-0 text-right">{p.adjusted}</TableCell></TableRow>
              ))}
              <TableRow className="font-medium"><TableCell colSpan={3}>Total adjusted RVUs</TableCell><TableCell className="pr-0 text-right">{r.payment.totalAdjusted}</TableCell></TableRow>
              <TableRow><TableCell colSpan={3}>× Conversion factor, dollars per RVU</TableCell><TableCell className="pr-0 text-right">${r.cf}</TableCell></TableRow>
              <TableRow className="font-medium"><TableCell colSpan={3}>Formula amount</TableCell><TableCell className="pr-0 text-right">{money(r.payment.formulaAmount)}</TableCell></TableRow>
              {r.payment.capApplied && <TableRow><TableCell colSpan={3}>Imaging cap (lower, so it applies)</TableCell><TableCell className="pr-0 text-right">{money(r.payment.capAmount!)}</TableCell></TableRow>}
              {r.percent !== 100 && <TableRow className="font-medium"><TableCell colSpan={3}>× {r.percent}% for both sides</TableCell><TableCell className="pr-0 text-right">{money(r.payment.allowed)}</TableCell></TableRow>}
            </tbody>
          </Table>
          <div className="mt-2 max-w-3xl space-y-1 text-sm text-muted-foreground">
            {floored && <p>The published work index here is {r.place!.work_gpci}. By law it cannot go below {r.release.work_gpci_floor} in this period.</p>}
            {r.release.adjustment_note && <p>{r.release.adjustment_note}</p>}
            <p>The 80% and 20% split assumes the yearly Part B deductible is already met. It leaves out the 2% federal sequestration cut to Medicare&apos;s share. Many preventive services, such as the yearly wellness visit, cost the patient nothing: Medicare pays the full allowed amount.</p>
          </div>
        </section>
      )}

      <section aria-labelledby="denials">
        <h2 id="denials" className="text-lg font-semibold">National volume and denials{r.volume && `, ${r.volume.data_year}`}</h2>
        {r.volume && r.rate ? (
          <>
            <dl className="num mt-3 flex flex-wrap gap-x-12 gap-y-4">
              <div><dt className="text-sm text-muted-foreground">Services denied</dt><dd className="text-2xl font-semibold">{rateText(r.rate)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Services submitted</dt><dd className="text-2xl">{count.format(r.volume.submitted)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Medicare payments</dt><dd className="text-2xl">${count.format(r.volume.paid)}</dd></div>
            </dl>
            <p className="mt-3 max-w-3xl text-sm text-muted-foreground">
              {["26", "TC"].includes(form.modifier) ? `Counts only services billed with ${form.modifier} as the first modifier. ` : "Counts all modifiers except 26 and TC. "}
              {r.volume.denied_hidden_max > 0 && "CMS hides counts of 10 or fewer, so the denial rate is a range for the services counted here. "}
              {r.volume.hidden_rows > 0 && `Groups too small for CMS to publish a volume are left out of the services and rate (${count.format(r.volume.hidden_rows)} here). `}
              A denied service may have been corrected and paid later.
            </p>
          </>
        ) : <p className="mt-2 text-sm text-muted-foreground">CMS published no usable national volume for this code.</p>}
      </section>
    </div>
  );
}

function rateText({ low, high }: { low: number; high: number }) {
  const [a, b] = [low.toFixed(1), high.toFixed(1)];
  return a === b ? `${a}%` : `${a}% to ${b}%`;
}
