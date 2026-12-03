/* Text extraction in the browser, so file contents stay on the editor's laptop and
   only the extracted text is sent to the Worker. PDFs use pdf.js (served from this
   app's own origin); Office files are read with the small ZIP reader. A PDF with
   almost no text per page is marked "scanned": it needs OCR, which comes with the
   bid-check phase. */
import { listEntries, readText } from "./zip.js";

export const TEXT_EXT = ["pdf", "docx", "xlsx", "pptx", "txt", "csv", "md"];
export const MAX_FILE = 80 * 1024 * 1024; // larger files are indexed by name only
const MAX_PAGES = 400;
const MAX_CHARS = 400_000;

let pdfjs;
async function pdf() {
  if (!pdfjs) {
    pdfjs = await import("/vendor/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";
  }
  return pdfjs;
}

const xmlText = (xml) =>
  xml
    .replace(/<\/(w:p|a:p|row|si)>/g, "\n")
    .replace(/<w:tab\/>|<\/c>/g, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&amp;/g, "&");

async function fromPdf(buf) {
  const lib = await pdf();
  const task = lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false });
  const doc = await task.promise;
  const pages = doc.numPages;
  const out = [];
  let chars = 0;
  for (let i = 1; i <= Math.min(pages, MAX_PAGES) && chars < MAX_CHARS; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const s = tc.items.map((it) => (it.str || "") + (it.hasEOL ? "\n" : " ")).join("");
    out.push(s);
    chars += s.length;
    page.cleanup();
  }
  await task.destroy();
  const text = out.join("\n\f\n");
  const dense = text.replace(/\s+/g, "").length / Math.max(1, Math.min(pages, MAX_PAGES));
  return { text, pages, status: dense < 25 ? "scanned" : "ok" };
}

async function fromOffice(buf, ext) {
  const zip = listEntries(buf);
  const names = [...zip.entries.keys()];
  let parts = [];
  if (ext === "docx") {
    const want = names.filter((n) => /^word\/(document|header\d*|footer\d*|footnotes)\.xml$/.test(n));
    for (const n of want) parts.push(xmlText(await readText(zip, n)));
  } else if (ext === "pptx") {
    const slides = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
    for (const n of slides) parts.push(xmlText(await readText(zip, n)));
    return { text: parts.join("\n\f\n"), pages: slides.length, status: "ok" };
  } else if (ext === "xlsx") {
    const wb = await readText(zip, "xl/workbook.xml");
    if (wb) parts.push([...wb.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => m[1]).join(" | "));
    const ss = await readText(zip, "xl/sharedStrings.xml");
    if (ss) parts.push(xmlText(ss));
    for (const n of names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
      const x = await readText(zip, n);
      const inline = [...x.matchAll(/<is>([\s\S]*?)<\/is>/g)].map((m) => xmlText(m[1]));
      if (inline.length) parts.push(inline.join("\n"));
    }
  }
  return { text: parts.join("\n"), pages: null, status: "ok" };
}
const num = (s) => +(s.match(/(\d+)\.xml$/) || [0, 0])[1];

/* file: a File. Returns { text, pages, status } where status is ok | scanned | name-only | error. */
export async function extract(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (!TEXT_EXT.includes(ext) || file.size > MAX_FILE) return { text: "", pages: null, status: "name-only" };
  try {
    const buf = await file.arrayBuffer();
    let r;
    if (ext === "pdf") r = await fromPdf(buf);
    else if (["docx", "xlsx", "pptx"].includes(ext)) r = await fromOffice(buf, ext);
    else r = { text: new TextDecoder().decode(buf), pages: null, status: "ok" };
    r.text = r.text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").slice(0, MAX_CHARS);
    if (r.status === "ok" && !r.text.trim()) r.status = ext === "pdf" ? "scanned" : "name-only";
    return r;
  } catch (e) {
    return { text: "", pages: null, status: "error", error: String(e && e.message || e).slice(0, 200) };
  }
}
