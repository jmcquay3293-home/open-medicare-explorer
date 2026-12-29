/** Searches that open in a new tab. Nothing is fetched here: they only build the address. */
const SUFFIX = /[\s,]+(?:P\.?\s?L\.?\s?L\.?\s?C|L\.?\s?L\.?\s?C|L\.?\s?L\.?\s?P|P\.?\s?C|P\.?\s?A|P\.?\s?S|S\.?\s?C|INC|INCORPORATED|CORP|CORPORATION|LTD|LIMITED)\.?$/i;
/** The legal ending is on the registration, not on the door. */
export function tradeName(name: string): string {
  let s = name.trim(), was = "";
  while (s !== was) { was = s; s = s.replace(SUFFIX, "").replace(/[\s,]+$/, ""); }
  return s || name.trim();
}
/** Suites differ between a website and the registry, so they only get in the way. */
const street = (s: string) => s.replace(/[\s,]+(?:(?:STE|SUITE|UNIT|APT|BLDG|BUILDING|ROOM|RM|FL|FLOOR)\b|#).*$/i, "").trim();
const google = (words: (string | undefined)[]) => `https://www.google.com/search?${new URLSearchParams({ q: words.map((w) => w?.trim()).filter(Boolean).join(" ") })}`;

export interface Business { name: string; dba?: string; street?: string; city?: string; state?: string }
/** The name on the door when the registration gives one, with its main address. */
export const businessSearch = (b: Business) => google([tradeName(b.dba || b.name), street(b.street ?? ""), b.city, b.state]);

export interface Person { name: string; work?: string; city?: string; state?: string }
/**
 * Google limited to LinkedIn profiles. LinkedIn's own search needs a sign-in and wants
 * every word to match, so a middle initial or a nearby city would hide the right person.
 */
export const personSearch = (p: Person) => {
  const words = p.name.trim().split(/\s+/), plain = words.filter((w, i) => i === 0 || !/^[A-Z]\.?$/i.test(w));
  return google(["site:linkedin.com/in", plain.join(" "), p.work, p.city, p.state]);
};
