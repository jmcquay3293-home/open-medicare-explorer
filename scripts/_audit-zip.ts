import { unzipSync, strFromU8 } from "fflate";
import { ZIP_SOURCE } from "../lib/cms/sources";
(async () => {
  const z = unzipSync(new Uint8Array(await (await fetch(ZIP_SOURCE.url)).arrayBuffer()), { filter: (f) => /ZIP5.*\.txt$/i.test(f.name) });
  for (const [n, b] of Object.entries(z)) {
    const t = strFromU8(b, true);
    if (/lyout/i.test(n)) console.log("[zip] LAYOUT " + JSON.stringify(t.slice(0, 4000)));
    else {
      const lines = t.split(/\r?\n/).filter(Boolean);
      console.log("[zip] rows " + lines.length + " samples " + JSON.stringify([lines[0], ...lines.filter((l) => l.slice(2, 7) === "14609")]));
      for (let c = 14; c < 30; c++) { const m = new Map<string, number>(); for (const l of lines) m.set(l[c], (m.get(l[c]) ?? 0) + 1); console.log(`[zip] col ${c + 1}: ${JSON.stringify([...m].slice(0, 12))}`); }
    }
  }
})();
