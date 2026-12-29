/** Works out which registry files to read from CMS's download page. */
export const NPPES_PAGE = "https://download.cms.gov/nppes/NPI_Files.html";
export interface WeeklyFile { url: string; from: string; to: string }

const day = (mmddyy: string) => `20${mmddyy.slice(4)}-${mmddyy.slice(0, 2)}-${mmddyy.slice(2, 4)}`;
export function findFiles(html: string): { monthly: string; weekly: WeeklyFile[] } {
  const links = [...html.matchAll(/href\s*=\s*["']([^"']+\.zip)["']/gi)].map((m) => new URL(m[1], NPPES_PAGE).href);
  const monthly = [...new Set(links.filter((u) => /NPPES_Data_Dissemination_[A-Z][a-z]+_\d{4}_V2\.zip$/.test(u)))];
  if (monthly.length === 0) throw new Error("Found no monthly registry file");
  // CMS can list the old and the new month together for a while.
  const when = (u: string) => { const [, month, year] = u.match(/_([A-Z][a-z]+)_(\d{4})_V2\.zip$/)!; return Date.parse(`${month} 1, ${year} UTC`); };
  if (monthly.some((u) => Number.isNaN(when(u)))) throw new Error(`Cannot read the month in ${monthly.join(", ")}`);
  monthly.sort((a, b) => when(b) - when(a));
  const weekly = [...new Set(links)].flatMap((url) => {
    const m = url.match(/_(\d{6})_(\d{6})_Weekly_V2\.zip$/);
    return m ? [{ url, from: day(m[1]), to: day(m[2]) }] : [];
  }).sort((a, b) => (a.to < b.to ? -1 : 1));
  return { monthly: monthly[0], weekly };
}
/** The last day covered, from a name such as npidata_pfile_20050523-20261213.csv. */
export function coveredTo(file: string): string {
  const m = file.match(/-(\d{4})(\d\d)(\d\d)\.csv$/);
  if (!m) throw new Error(`Cannot read the date in ${file}`);
  return `${m[1]}-${m[2]}-${m[3]}`;
}
