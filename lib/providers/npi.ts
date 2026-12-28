/** True when the 10 digits pass the NPI check-digit test (Luhn, with prefix 80840). */
export function isValidNpi(npi: string): boolean {
  if (!/^[12]\d{9}$/.test(npi)) return false;
  let sum = 24; // what the 80840 prefix adds
  for (let i = 0; i < 10; i++) {
    let d = +npi[9 - i];
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

const TITLES = /^(dr|mr|mrs|ms|md|do|phd|dpm|dds|dmd|np|pa|rn|pt|ot|jr|sr)$/i;

/** The ways a typed name could split into first and last. Middle names and initials are common. */
export function splitName(input: string): { first?: string; last: string }[] {
  const tidy = (s: string) => s.replace(/[^\p{L}\p{N}' -]/gu, " ").split(/\s+/).filter((w) => w && !TITLES.test(w));
  if (input.includes(",")) {
    const [last, rest] = input.split(",", 2).map(tidy);
    if (last.length && rest.length) return [{ first: rest[0], last: last.join(" ") }];
  }
  const w = tidy(input);
  if (w.length === 0) return [];
  if (w.length === 1) return [{ last: w[0] }];
  if (w.length === 2) return [{ first: w[0], last: w[1] }];
  return [{ first: w[0], last: w[w.length - 1] }, { first: w[0], last: w.slice(1).join(" ") }];
}
