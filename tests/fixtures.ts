/** Made-up rows in the shape of the CMS files. Not real Medicare data. */
export function rvuCsv(o: { cf?: string; qp?: string; combined?: boolean; breakTotals?: boolean } = {}) {
  const { cf = "33.4009", qp = "32.9548", combined = false, breakTotals = false } = o;
  const w = combined ? 32 : 31;
  const pad = (r: string[]) => [...r, ...Array(w - r.length).fill("")].join(",");
  const h = [
    ["", "", "", "", "NOT USED", "", "NON-FAC", "NON-", "", "", "", "NON-", "", "", "", "", "", "", "", "", "", "", "", "", "", ...(combined ? ["QPP"] : []), "", "", "DIAGNOSTIC", "NON-FACILITY PE USED", "FACILITY PE USED", ""],
    ["", "", "", "STATUS", "FOR MEDICARE", "WORK", "PE", "FAC NA", "FACILITY", "FAC NA", "MP", "FACILITY", "FACILITY", "PCTC", "GLOB", "PRE", "INTRA", "POST", "MULT", "BILAT", "ASST", "CO-", "TEAM", "ENDO", "CONV", ...(combined ? ["CONV"] : []), "SUPERVISION", "CALCULATION", "IMAGING", "FOR OPPS", "FOR OPPS", "MP USED FOR OPPS"],
    ["HCPCS", "MOD", "DESCRIPTION", "CODE", "PAYMENT", "RVU", "RVU", "INDICATOR", "PE RVU", "INDICATOR", "RVU", "TOTAL", "TOTAL", "IND", "DAYS", "OP", "OP", "OP", "PROC", "SURG", "SURG", "SURG", "SURG", "BASE", "FACTOR", ...(combined ? ["FACTOR"] : []), "", "FLAG", "FAMILY", "PAYMENT AMOUNT", "PAYMENT AMOUNT", "PAYMENT AMOUNT"],
  ];
  const row = (c: string, m: string, d: string, s: string, work: number, nf: number, fac: number, mp: number, bilat: string, opps = [0, 0, 0], na = ["", ""]) =>
    [c, m, d, s, "", work.toFixed(2), nf.toFixed(2), na[0], fac.toFixed(2), na[1], mp.toFixed(2), (work + nf + mp + (breakTotals ? 1 : 0)).toFixed(2), (work + fac + mp).toFixed(2),
      "0", "000", "0.00", "0.00", "0.00", "0", bilat, "0", "0", "0", "", cf, ...(combined ? [qp] : []), "09", "0", "99", ...opps.map((x) => x.toFixed(2))].join(",");
  return [
    pad(["2026 National Physician Fee Schedule Relative Value File"]),
    pad(['"CPT codes and descriptions only are copyright AMA. All rights reserved."']),
    ...h.map((r) => r.join(",")),
    row("99213", "", "Test visit", "A", 1.3, 1.46, 0.55, 0.09, "0"),
    row("70553", "", "Test scan", "A", 2.29, 8, 8, 0.1, "3", [4, 4, 0.1]),
    row("70553", "TC", "Test scan", "A", 0, 7, 7, 0.02, "3", [3, 3, 0.02]),
    row("70553", "26", "Test scan", "A", 2.29, 1, 1, 0.08, "3"),
    row("20610", "", "Test joint", "A", 0.79, 1.02, 0.4, 0.12, "1"),
    row("99221", "", "Test inpatient", "A", 1.63, 0.7, 0.7, 0.2, "0", [0, 0, 0], ["NA", ""]),
    row("00100", "", "Test anesthesia", "J", 0, 0, 0, 0, "9"),
    row("36299", "", "Test unlisted", "C", 0, 0, 0, 0, "0"),
  ].join("\n");
}

export function gpciCsv(two = true) {
  const rows = [
    "ADDENDUM E. Test file,,,,,,,",
    `Medicare Administrative Contractor (MAC),State,Locality Number,Locality Name,${two ? "2026 PW GPCI (without 1.0 Floor),2026 PW GPCI (with 1.0 Floor)" : "2027 PW GPCI*"},2026 PE GPCI,2026 MP GPCI`,
    `13282,NY,99,REST OF STATE*,0.980${two ? ",1.000" : ""},0.940,0.600`,
    `13202,NY,01,MANHATTAN,1.064${two ? ",1.064" : ""},1.162,1.586`,
    `1112,CA,05,SAN FRANCISCO,1.090${two ? ",1.090" : ""},1.400,0.450`,
  ];
  for (let i = 0; i < 50; i++) rows.push(`99${100 + i},ZZ,${i},FILLER ${i},1.000${two ? ",1.000" : ""},1.000,1.000`);
  return [...rows, "* A footnote,,,,,,,"].join("\n");
}

export const zip5Txt = ["NY146091328299B 01 0", "NY100011320201  01 0", "CA941030111205  01 0", "NY999991328299  0", "NY999991320201  0"].join("\r\n");

export const pspsCsv = [
  "HCPCS_CD,HCPCS_INITIAL_MODIFIER_CD,PROVIDER_SPEC_CD,CARRIER_NUM,PSPS_SUBMITTED_SERVICE_CNT,PSPS_DENIED_SERVICES_CNT,PSPS_NCH_PAYMENT_AMT",
  "99213,,11,00001,1000,50,60000.50",
  "99213,25,11,00002,500,*,30000",
  "99213,,11,00003,*,*,400.25",
  "99213,,11,00004,4,*,100",
  "70553,TC,30,00001,200,20,9000",
].join("\n");
