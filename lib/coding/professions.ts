/**
 * The specialties in Coding patterns. Therapy is matched by the wording CMS's
 * files share. Physician labels are matched whole, because "Neurology" contains
 * "urology". `groups` finds the same people in CMS's group lists, where a loose
 * match is harmless: only clinicians already found in the billing data are kept.
 */
export interface Profession {
  id: string; name: string; kind: "therapy" | "physician" | "facility" | "advanced"; sample: string;
  match?: string; labels?: readonly string[]; groups: string | null;
  /** For nurse practitioners and PAs: the specialty of the group they bill through. */
  of?: string;
}
/** Specialties CMS states outright. */
export const STATED: readonly Profession[] = [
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

/**
 * CMS gives nurse practitioners and PAs no specialty, so theirs comes from the
 * groups they bill through: the specialty most of the group's physicians have.
 */
const advanced = (of: string, place: string, sample: string): Profession => ({ id: `${of}-A`, of, name: `NPs and PAs in ${place} groups`, kind: "advanced", groups: null, sample });
export const ADVANCED: readonly Profession[] = [
  advanced("POD", "podiatry", "11721"), advanced("ORTHO", "orthopedic", "20610"), advanced("FM", "family medicine", "99214"), advanced("CARD", "cardiology", "99214"), advanced("GI", "gastroenterology", "99214"), advanced("URO", "urology", "99213"),
  { id: "APP", name: "NPs and PAs in other or mixed groups", kind: "advanced", groups: null, sample: "99214" },
];
export const ADVANCED_TYPES = ["Nurse Practitioner", "Physician Assistant"] as const;
export const isAdvanced = (type: string) => ADVANCED_TYPES.some((t) => t.toLowerCase() === type.trim().toLowerCase());
/** One specialty across all of the person's groups, or the catch-all. */
export function advancedProfession(groupSpecialties: string[]): Profession {
  const [first] = groupSpecialties;
  return ADVANCED.find((p) => p.of && p.of === first && groupSpecialties.every((s) => s === first)) ?? ADVANCED[ADVANCED.length - 1];
}

const PHYSICIAN_WORDS: [string, RegExp][] = [
  ["POD", /^PODIATR/], ["ORTHO", /^ORTHOPEDIC SURGERY/], ["FM", /^FAMILY (PRACTICE|MEDICINE)/], ["CARD", /CARDIOLOGY|^CARDIOVASCULAR DISEASE|CARDIAC ELECTROPHYSIOLOGY/], ["GI", /^GASTROENTEROLOGY/], ["URO", /^UROLOGY/],
];
const NOT_PHYSICIAN = /NURSE|ASSISTANT|THERAP|SPEECH|AUDIOLOG|DIETITIAN|NUTRITION|SOCIAL WORK|PSYCHOLOGIST|COUNSELOR|MIDWIFE|IMMUNIZ|PHARMAC/;
/**
 * A group's specialty from its members' enrollment types, such as "PRACTITIONER -
 * UROLOGY". Only physicians count, and one specialty must be over half of them.
 */
export function groupSpecialty(members: Iterable<[string, number]>): string {
  const by = new Map<string, number>();
  let all = 0;
  for (const [type, n] of members) {
    const t = type.toUpperCase().replace(/^PRACTITIONER\s*-\s*/, "").trim();
    if (!t || NOT_PHYSICIAN.test(t)) continue;
    const id = PHYSICIAN_WORDS.find(([, re]) => re.test(t))?.[0] ?? "";
    all += n;
    by.set(id, (by.get(id) ?? 0) + n);
  }
  return [...by].find(([id, n]) => id && n * 2 > all)?.[0] ?? "";
}

export const PROFESSIONS: readonly Profession[] = [...STATED, ...ADVANCED];
/** For the middle of a sentence. */
export const inText = (p: Profession) => (p.kind === "advanced" ? p.name : p.name.toLowerCase());

export const professionById = (id: string): Profession | null => PROFESSIONS.find((p) => p.id === id) ?? null;
export function professionOf(providerType: string): Profession | null {
  const t = providerType.trim().toLowerCase();
  return STATED.find((p) => (p.labels ? p.labels.some((l) => l.toLowerCase() === t) : t.includes(p.match!.toLowerCase()))) ?? null;
}
