/* Reads a VITRO site specifications workbook (.xlsx) as a grid: one column per site,
   one row per specification item. The plain-text extraction used for search loses which
   value belongs to which site; this keeps it.

   Layout it expects, as in "VITRO Specifications Table": a header row with a cell
   reading "Data Center name" and the site names to its right; to the left of the site
   columns, label cells (section, item, description, benchmark, example); merged cells
   for sections and for values shared by several sites.

   Rows on capacity and the customer base are dropped here and never leave the laptop:
   capacity figures (and planned "ultimate" capacity above all) must not reach bid
   answers or exports, which can end up outside the company. */
import { listEntries, readText } from "./zip.js";

// Tested against the short label cells (section and item names), not descriptions or
// benchmarks, which mention capacity in passing ("cooling capacity of the standby machines").
const DROP_ROW = /\bcapacity\b|\bultimate\b|\bsellable\b|customer\s*base|customerbase/i;
const KEEP_ROW = /\bload(?:ing)?\s+capacity\b/i;

/* True for a row about capacity or the customer base. label: the row's label parts.
   The Worker runs this again on what it stores. */
export const restrictedRow = (label) =>
  (label || []).some((x) => typeof x === "string" && x.length <= 90 && DROP_ROW.test(x) && !KEEP_ROW.test(x));

const decode = (s) =>
  s
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
const runs = (xml) => decode([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));
const clean = (s) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[ \t　]+/g, " ").replace(/ *\n */g, "\n").trim();

function colNum(ref) {
  const letters = ref.match(/^[A-Z]+/)[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
const cellRC = (ref) => ({ c: colNum(ref), r: Number(ref.match(/\d+$/)[0]) });

/* Some sheets mark availability with Wingdings-style letters: n is a filled box (yes)
   and q an empty box (no). Anything else is kept as written. */
function marker(v) {
  const m = v.match(/^([nq●○])(?:\s*\n?\s*\((.*)\))?$/s);
  if (!m) return v;
  const yes = m[1] === "n" || m[1] === "●";
  return (yes ? "Yes" : "No") + (m[2] ? ` (${clean(m[2])})` : "");
}

async function sheetGrid(zip, path, shared) {
  const xml = await readText(zip, path);
  if (!xml) return null;
  const grid = new Map(); // "r:c" -> text
  for (const m of xml.matchAll(/<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[1];
    const ref = (attrs.match(/\br="([A-Z]+\d+)"/) || [])[1];
    if (!ref || !m[2]) continue;
    const t = (attrs.match(/\bt="(\w+)"/) || [])[1];
    let v;
    if (t === "s") v = shared[Number((m[2].match(/<v>(\d+)<\/v>/) || [])[1])];
    else if (t === "inlineStr") v = runs(m[2]);
    else v = decode((m[2].match(/<v>([\s\S]*?)<\/v>/) || [])[1] || "");
    v = clean(v);
    if (v) {
      const { r, c } = cellRC(ref);
      grid.set(r + ":" + c, v);
    }
  }
  // merged ranges: copy the top-left value into every cell of the range
  for (const m of xml.matchAll(/<mergeCell\s+ref="([A-Z]+\d+):([A-Z]+\d+)"/g)) {
    const a = cellRC(m[1]);
    const b = cellRC(m[2]);
    const v = grid.get(a.r + ":" + a.c);
    if (!v) continue;
    for (let r = a.r; r <= b.r; r++) for (let c = a.c; c <= b.c; c++) if (!grid.has(r + ":" + c)) grid.set(r + ":" + c, v);
  }
  return grid;
}

/* buf: the .xlsx bytes. Returns null when no sheet has a "Data Center name" header,
   else { sheet, sites: [name], rows: [{ label: [part], benchmark, values: { site: text } }], dropped }. */
export async function readSpecSheet(buf) {
  const zip = listEntries(buf);
  const ss = await readText(zip, "xl/sharedStrings.xml");
  const shared = ss ? [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => clean(runs(m[1]))) : [];
  const wb = (await readText(zip, "xl/workbook.xml")) || "";
  const rels = (await readText(zip, "xl/_rels/workbook.xml.rels")) || "";
  const target = Object.fromEntries([...rels.matchAll(/<Relationship\s[^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const relsAlt = Object.fromEntries([...rels.matchAll(/<Relationship\s[^>]*?Target="([^"]+)"[^>]*?Id="([^"]+)"/g)].map((m) => [m[2], m[1]]));
  const sheets = [...wb.matchAll(/<sheet\s[^>]*?name="([^"]+)"[^>]*?r:id="([^"]+)"/g)].map((m) => {
    const t = target[m[2]] || relsAlt[m[2]] || "";
    return { name: decode(m[1]), path: t.startsWith("/") ? t.slice(1) : "xl/" + t.replace(/^\.?\//, "") };
  });

  for (const sh of sheets) {
    const grid = await sheetGrid(zip, sh.path, shared);
    if (!grid) continue;
    let head = null;
    for (const [k, v] of grid) {
      if (/^data\s*cent(?:er|re)\s*name$/i.test(v)) {
        const [r, c] = k.split(":").map(Number);
        if (!head || r < head.r) head = { r, c };
      }
    }
    if (!head) continue;

    // site columns: named cells right of the header cell, preferring "VITRO ..." names
    let siteCols = [];
    let maxC = 0;
    for (const k of grid.keys()) maxC = Math.max(maxC, Number(k.split(":")[1]));
    for (let c = head.c + 1; c <= maxC; c++) {
      const v = grid.get(head.r + ":" + c);
      if (v && !siteCols.some((s) => s.name === v)) siteCols.push({ c, name: v });
    }
    const named = siteCols.filter((s) => /^vitro\b/i.test(s.name));
    if (named.length >= 2) siteCols = named;
    if (!siteCols.length) continue;
    const firstSite = Math.min(...siteCols.map((s) => s.c));

    let maxR = 0;
    for (const k of grid.keys()) maxR = Math.max(maxR, Number(k.split(":")[0]));
    const rows = [];
    let dropped = 0;
    for (let r = head.r + 1; r <= maxR; r++) {
      const left = [];
      for (let c = 1; c < firstSite; c++) {
        const v = grid.get(r + ":" + c);
        if (v && !left.includes(v)) left.push(v);
      }
      const values = {};
      for (const s of siteCols) {
        const v = grid.get(r + ":" + s.c);
        if (v) values[s.name] = marker(v);
      }
      if (!left.length && !Object.keys(values).length) continue;
      const examples = left.filter((x) => /^<e\.g\.>/i.test(x));
      const parts = left.filter((x) => !/^<e\.g\.>/i.test(x));
      // the benchmark is the label cell just before the site columns, when it reads as a standard
      const benchCell = grid.get(r + ":" + (firstSite - 1)) || "";
      const benchmark = parts.length > 1 && parts[parts.length - 1] === benchCell && /not less than|over|or above|is (?:required|defined|available)|available|installed|stationed|defined|\d/i.test(benchCell) ? benchCell : "";
      const label = benchmark ? parts.slice(0, -1) : parts;
      if (restrictedRow(label)) {
        dropped++;
        continue;
      }
      if (!Object.keys(values).length) continue;
      rows.push({ label: label.slice(0, 6).map((x) => x.slice(0, 300)), benchmark: benchmark.slice(0, 300), example: (examples[0] || "").slice(0, 200), values });
    }
    return { sheet: sh.name, sites: siteCols.map((s) => s.name), rows, dropped };
  }
  return null;
}
