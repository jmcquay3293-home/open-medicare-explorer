import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SubmitButton } from "@/components/submit-button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isValidNpi } from "@/lib/providers/npi";
import { searchProviders, type Provider } from "@/lib/providers/nppes";

export const metadata: Metadata = { title: "Provider lookup", description: "Find a provider and compare what Medicare allowed with the fee schedule." };

const STATES = "AK AL AR AZ CA CO CT DC DE FL GA GU HI IA ID IL IN KS KY LA MA MD ME MI MN MO MS MT NC ND NE NH NJ NM NV NY OH OK OR PA PR RI SC SD TN TX UT VA VI VT WA WI WV WY".split(" ");
const Alert = ({ children }: { children: React.ReactNode }) => <p role="alert" className="rounded-md bg-warning p-4 text-warning-foreground">{children}</p>;

export default async function ProvidersPage({ searchParams }: PageProps<"/providers">) {
  const p = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v ?? "").trim();
  const q = one(p.q).slice(0, 100), state = STATES.includes(one(p.state)) ? one(p.state) : "";
  const digits = q.replace(/[\s-]/g, "");
  if (isValidNpi(digits)) redirect(`/providers/${digits}`);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Look up a provider</h1>
        <p className="mt-1 max-w-2xl text-muted-foreground">See a provider&apos;s registry profile, what they billed Original Medicare, and how the amounts compare with the fee schedule.</p>
      </div>
      <Form action="/providers" key={`${q}|${state}`} className="grid items-end gap-4 rounded-md border bg-card p-4 sm:grid-cols-[1fr_12rem_auto] sm:p-6">
        <div className="space-y-1.5"><Label htmlFor="q">NPI, or the name of a person or organization</Label><Input id="q" name="q" defaultValue={q} required minLength={2} maxLength={100} autoComplete="off" /></div>
        <div className="space-y-1.5"><Label htmlFor="state">State</Label>
          <NativeSelect id="state" name="state" defaultValue={state}><option value="">Any state</option>{STATES.map((s) => <option key={s}>{s}</option>)}</NativeSelect></div>
        <SubmitButton label="Search" busy="Searching…" />
      </Form>
      <div aria-live="polite">{q && <Results q={q} digits={digits} state={state} />}</div>
    </div>
  );
}

async function Results({ q, digits, state }: { q: string; digits: string; state: string }) {
  if (/^\d+$/.test(digits))
    return <Alert>{digits.length === 10 ? `${digits} is not a valid NPI. Its check digit does not match, so one of the numbers is probably mistyped.` : "An NPI has 10 digits. Check the number, or search by name."}</Alert>;
  if ((q.match(/\p{L}/gu) ?? []).length < 2) return <Alert>Enter at least 2 letters of the name.</Alert>;

  let found: { providers: Provider[]; more: boolean };
  try { found = await searchProviders(q, state); } catch (e) {
    console.error("provider search failed", e);
    return <Alert>The NPPES registry is not responding. Please try again in a minute.</Alert>;
  }
  if (found.providers.length === 0) return <Alert>No active provider matches “{q}”{state && ` in ${state}`}. Try only the last name, or a different state.</Alert>;
  return (
    <section aria-labelledby="results">
      <h2 id="results" className="text-lg font-semibold">{found.more ? `First ${found.providers.length} matches` : found.providers.length === 1 ? "1 match" : `${found.providers.length} matches`}</h2>
      {found.more && <p className="text-sm text-muted-foreground">There are more. Add a first name or a state to narrow the list.</p>}
      <ul className="mt-3 divide-y border-y">
        {found.providers.map((r) => (
          <li key={r.npi}>
            <Link href={`/providers/${r.npi}`} prefetch={false} className="grid gap-x-6 gap-y-0.5 py-3 hover:bg-accent sm:grid-cols-[1fr_1fr_auto] sm:px-2">
              <span><span className="font-medium">{r.name}{r.credential && `, ${r.credential}`}</span>{r.otherNames.length > 0 && <span className="block text-sm text-muted-foreground">Also known as {r.otherNames.slice(0, 2).join("; ")}</span>}</span>
              <span className="text-sm text-muted-foreground">{[r.specialties[0]?.name, r.locations[0] && `${r.locations[0].city}, ${r.locations[0].state}`].filter(Boolean).join(" · ")}</span>
              <span className="num text-sm text-muted-foreground">{r.npi}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
