/**
 * The specialties in Coding patterns. Therapy is matched by the wording CMS's
 * files share. Physician labels are matched whole, because "Neurology" contains
 * "urology". `groups` finds the same people in CMS's group lists, where a loose
 * match is harmless: only clinicians already found in the billing data are kept.
 */
export interface Profession {
  id: string; name: string; kind: "therapy" | "physician" | "facility"; sample: string;
  match?: string; labels?: readonly string[]; groups: string | null;
}
export const PROFESSIONS: readonly Profession[] = [
  { id: "PT", name: "Physical therapists", kind: "therapy", match: "Physical Therapist", groups: "Physical Therapist", sample: "97110" },
  { id: "OT", name: "Occupational therapists", kind: "therapy", match: "Occupational Therapist", groups: "Occupational Therapist", sample: "97530" },
  { id: "SLP", name: "Speech-language pathologists", kind: "therapy", match: "Speech Language Pathologist", groups: "Speech Language Pathologist", sample: "92507" },
  { id: "AUD", name: "Audiologists", kind: "therapy", match: "Audiologist", groups: "Audiologist", sample: "92557" },
  { id: "RD", name: "Dietitians", kind: "therapy", match: "Dietitian", groups: "Dietitian", sample: "97802" },
  { id: "POD", name: "Podiatrists", kind: "physician", labels: ["Podiatry"], groups: "Podiatr", sample: "11721" },
  { id: "ORTHO", name: "Orthopedic surgeons", kind: "physician", labels: ["Orthopedic Surgery"], groups: "Orthopedic", sample: "20610" },
  { id: "FM", name: "Family physicians", kind: "physician", labels: ["Family Practice", "Family Medicine"], groups: "Family", sample: "99214" },
  { id: "CARD", name: "Cardiologists", kind: "physician", groups: "Cardi", sample: "93000",
    labels: ["Cardiology", "Interventional Cardiology", "Clinical Cardiac Electrophysiology", "Cardiac Electrophysiology", "Advanced Heart Failure and Transplant Cardiology"] },
  { id: "GI", name: "Gastroenterologists", kind: "physician", labels: ["Gastroenterology"], groups: "Gastroenterolog", sample: "45385" },
  { id: "URO", name: "Urologists", kind: "physician", labels: ["Urology"], groups: "Urology", sample: "52000" },
  // Surgery centers bill as organizations, so they have no group to look up.
  { id: "ASC", name: "Surgery centers", kind: "facility", labels: ["Ambulatory Surgical Center"], groups: null, sample: "66984" },
];

export const professionById = (id: string): Profession | null => PROFESSIONS.find((p) => p.id === id) ?? null;
export function professionOf(providerType: string): Profession | null {
  const t = providerType.trim().toLowerCase();
  return PROFESSIONS.find((p) => (p.labels ? p.labels.some((l) => l.toLowerCase() === t) : t.includes(p.match!.toLowerCase()))) ?? null;
}
