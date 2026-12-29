/** The allied health professions in Coding patterns. `match` is the wording CMS's files share. */
export const PROFESSIONS = [
  { id: "PT", name: "Physical therapists", match: "Physical Therapist", sample: "97110" },
  { id: "OT", name: "Occupational therapists", match: "Occupational Therapist", sample: "97530" },
  { id: "SLP", name: "Speech-language pathologists", match: "Speech Language Pathologist", sample: "92507" },
  { id: "AUD", name: "Audiologists", match: "Audiologist", sample: "92557" },
  { id: "RD", name: "Dietitians", match: "Dietitian", sample: "97802" },
] as const;
export type Profession = (typeof PROFESSIONS)[number];

export const professionById = (id: string): Profession | null => PROFESSIONS.find((p) => p.id === id) ?? null;
export const professionOf = (providerType: string): Profession | null =>
  PROFESSIONS.find((p) => providerType.toLowerCase().includes(p.match.toLowerCase())) ?? null;
