import { OWNER_TYPES, readOwnerFilters, specialtyLabel } from "@/lib/prospects/established-filters";
import { csvCell, phone } from "@/lib/prospects/filters";
import { getOwners } from "@/lib/prospects/owner-queries";
import { EXPORT_MAX } from "@/lib/prospects/queries";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const f = readOwnerFilters(Object.fromEntries([...new Set(params.keys())].map((k) => [k, params.getAll(k)])));
  try {
    const rows = await getOwners(f, EXPORT_MAX, 0);
    const head = ["Practice", "Also known as", "Type", "Main specialty", "Clinicians", "Clinicians by specialty", "Bill only here", "Offices", "Possible other offices", "New clinicians (180 days)", "Possible new clinicians", "New clinician NPIs and dates", "Billing groups", "Signals met", "Signals", "2024 Medicare services placed", "Services per placed clinician", "Street", "City", "State", "ZIP", "Phone", "Official", "Title", "Official phone", "States", "Cities", "Registered since", "Possible Athelas customer"];
    const body = rows.map((r) => [r.name, r.dba, OWNER_TYPES.find((t) => t.id === r.type)?.name ?? r.type, specialtyLabel(r.specialty), r.clinicians, r.specialties.map((s) => `${specialtyLabel(s)} ${r.mix[s]}`).join("; "), r.placed, r.offices, r.offices_possible, r.joined.length, r.joined_possible, r.joined.join("; "), r.entities,
      r.fit.length, r.fit.join("; "), r.services, r.placed > 0 ? Math.round(r.services / r.placed) : null, r.street, r.city, r.state, r.zip, phone(r.phone), r.official, r.title, phone(r.official_phone), r.states.join(" "), r.cities.join("; "), r.since, r.customer].map(csvCell).join(","));
    return new Response(`\uFEFF${[head.join(","), ...body].join("\r\n")}\r\n`, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="established-practices.csv"', "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  } catch (e) {
    console.error("established export failed", e);
    return new Response("The database is not responding. Please try again in a minute.", { status: 503 });
  }
}
