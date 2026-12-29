import { csvCell, KINDS, phone, readFilters } from "@/lib/prospects/filters";
import { EXPORT_MAX, getProspects } from "@/lib/prospects/queries";
import { specialtyName } from "@/lib/prospects/specialties";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const f = readFilters(Object.fromEntries([...new Set(params.keys())].map((k) => [k, params.getAll(k)])));
  try {
    const rows = await getProspects(f, EXPORT_MAX, 0);
    const head = ["Practice", "Also known as", "Specialty", "Lead type", "Why", "Street", "City", "State", "ZIP", "Practice phone", "Official", "Title", "Official phone", "NPI", "Registered", "Added location", "Owner size", "Clinicians at this address", "Clinicians at all owner addresses", "Owner addresses", "Medicare clinicians", "Possible matches not counted"];
    const body = rows.map((r) => [r.name, r.dba, specialtyName(r.specialty), KINDS.find((k) => k.id === r.kind)?.name ?? r.kind, r.reason, r.street, r.city, r.state, r.zip,
      phone(r.phone), r.official, r.title, phone(r.official_phone), r.npi, r.enumerated, r.added, r.size ?? "Unknown", r.nearby, r.owner_clinicians, r.owner_sites, r.medicare, r.possible].map(csvCell).join(","));
    // The mark at the start tells Excel the file is UTF-8.
    return new Response(`\uFEFF${[head.join(","), ...body].join("\r\n")}\r\n`, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="prospects.csv"', "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  } catch (e) {
    console.error("prospect export failed", e);
    return new Response("The database is not responding. Please try again in a minute.", { status: 503 });
  }
}
