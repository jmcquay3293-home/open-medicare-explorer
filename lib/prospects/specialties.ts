/** What Athelas-style outpatient practices register as. `codes` are NUCC taxonomy prefixes. */
export const SPECIALTIES = [
  { id: "PT", clinic: "therapy", name: "Physical therapy and rehab", codes: ["2251", "261QP2000X", "261QR0400X", "261QR0401X"], start: true },
  { id: "OT", clinic: "therapy", name: "Occupational therapy", codes: ["225X"], start: true },
  { id: "SLP", clinic: "therapy", name: "Speech therapy", codes: ["235Z"], start: true },
  { id: "POD", clinic: "medical", name: "Podiatry", codes: ["213E", "261QP1100X"], start: true },
  { id: "ORTHO", clinic: "medical", name: "Orthopedics", codes: ["207X"], start: true },
  { id: "FM", clinic: "medical", name: "Family medicine", codes: ["207Q"], start: false },
  { id: "CARD", clinic: "medical", name: "Cardiology", codes: ["207RC0000X", "207RC0001X", "207RI0011X", "207RA0001X"], start: false },
  { id: "GI", clinic: "medical", name: "Gastroenterology", codes: ["207RG0100X"], start: false },
  { id: "URO", clinic: "medical", name: "Urology", codes: ["2088"], start: false },
  { id: "ASC", clinic: "facility", name: "Surgery centers", codes: ["261QA1903X"], start: false },
  { id: "UC", clinic: "facility", name: "Urgent care", codes: ["261QU0200X"], start: false },
] as const;

export const CLINICS = [{ id: "therapy", name: "Therapy" }, { id: "medical", name: "Medical" }, { id: "facility", name: "Surgery or urgent care" }] as const;
export const clinicOf = (id: string) => CLINICS.find((c) => c.id === SPECIALTIES.find((s) => s.id === id)?.clinic) ?? null;

export const specialtyOf = (taxonomy: string): string | null =>
  SPECIALTIES.find((s) => s.codes.some((c) => taxonomy.startsWith(c)))?.id ?? null;
export const specialtyName = (id: string): string => SPECIALTIES.find((s) => s.id === id)?.name ?? id;
/** A quick test for a whole registry line, before the slow work of splitting it. */
export const ANY_SPECIALTY = new RegExp(`"(?:${SPECIALTIES.flatMap((s) => s.codes).join("|")})`);
