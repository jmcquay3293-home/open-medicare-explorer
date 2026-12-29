/** What Athelas-style outpatient practices register as. `codes` are NUCC taxonomy prefixes. */
export const SPECIALTIES = [
  { id: "PT", name: "Physical therapy and rehab", codes: ["2251", "261QP2000X", "261QR0400X", "261QR0401X"], start: true },
  { id: "OT", name: "Occupational therapy", codes: ["225X"], start: true },
  { id: "SLP", name: "Speech therapy", codes: ["235Z"], start: true },
  { id: "POD", name: "Podiatry", codes: ["213E", "261QP1100X"], start: true },
  { id: "ORTHO", name: "Orthopedics", codes: ["207X"], start: true },
  { id: "FM", name: "Family medicine", codes: ["207Q"], start: false },
  { id: "CARD", name: "Cardiology", codes: ["207RC0000X", "207RC0001X", "207RI0011X", "207RA0001X"], start: false },
  { id: "GI", name: "Gastroenterology", codes: ["207RG0100X"], start: false },
  { id: "URO", name: "Urology", codes: ["2088"], start: false },
  { id: "ASC", name: "Surgery centers", codes: ["261QA1903X"], start: false },
  { id: "UC", name: "Urgent care", codes: ["261QU0200X"], start: false },
] as const;

export const specialtyOf = (taxonomy: string): string | null =>
  SPECIALTIES.find((s) => s.codes.some((c) => taxonomy.startsWith(c)))?.id ?? null;
export const specialtyName = (id: string): string => SPECIALTIES.find((s) => s.id === id)?.name ?? id;
/** A quick test for a whole registry line, before the slow work of splitting it. */
export const ANY_SPECIALTY = new RegExp(`"(?:${SPECIALTIES.flatMap((s) => s.codes).join("|")})`);
