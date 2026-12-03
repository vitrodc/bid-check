/* Excel export of a bid check, in VITRO house style: cobalt header row with white
   bold text, alternate rows #EEEEF7, #D1D1D1 borders, Aptos for text and Consolas for
   figures, a source line under every table and the confidentiality footer. ExcelJS is
   served from /vendor and loaded only when someone exports. */
import { slccCheck, deliveryCheck, peso, ROLE_LABEL, CATEGORY_BY_ID } from "/lib/analyze.js";

const COBALT = "FF00006E";
const ROW_ALT = "FFEEEEF7";
const BORDER = "FFD1D1D1";
const MUTED = "FF5A5A6E";
const FOOTER = "VITRO Data Centers · A PLDT Group Company · Confidential";
const STATUS_LABEL = { "not-reviewed": "Not reviewed", comply: "Comply", partial: "Partial", "not-comply": "Not comply", clarify: "Clarify", na: "N/A" };
const CHECK_LABEL = { pass: "Pass", fail: "Fail", incomplete: "Incomplete", "not-entered": "Not entered" };
const DECISION_LABEL = { open: "Open", bid: "Bid", "no-bid": "No bid" };
const EFFECT_LABEL = { "no-change": "No change", clarifies: "Clarifies", unanswered: "Unanswered" };

export function loadExcel() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "/vendor/exceljs.min.js";
    s.onload = () => resolve(window.ExcelJS);
    s.onerror = () => reject(new Error("could not load the Excel library"));
    document.head.appendChild(s);
  });
}

const border = { top: { style: "thin", color: { argb: BORDER } }, left: { style: "thin", color: { argb: BORDER } }, bottom: { style: "thin", color: { argb: BORDER } }, right: { style: "thin", color: { argb: BORDER } } };

function sheet(wb, name, title, cols) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 3 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  ws.headerFooter.oddFooter = `&L&8${FOOTER}&R&8Page &P of &N`;
  ws.columns = cols.map((c) => ({ width: c.width }));
  const t = ws.getCell("A1");
  t.value = title;
  t.font = { name: "Aptos Display", size: 16, bold: true, color: { argb: COBALT } };
  ws.getRow(1).height = 24;
  const h = ws.getRow(3);
  cols.forEach((c, i) => {
    const cell = h.getCell(i + 1);
    cell.value = c.header;
    cell.font = { name: "Aptos", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COBALT } };
    cell.alignment = { vertical: "middle", wrapText: true };
    cell.border = border;
  });
  return ws;
}

function addRows(ws, cols, rows) {
  rows.forEach((r, k) => {
    const row = ws.addRow(r);
    row.eachCell({ includeEmpty: true }, (cell, i) => {
      const c = cols[i - 1] || {};
      cell.font = { name: c.mono ? "Consolas" : "Aptos", size: 10 };
      cell.alignment = { vertical: "top", wrapText: true };
      cell.border = border;
      if (c.numFmt) cell.numFmt = c.numFmt;
      if (k % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ROW_ALT } };
    });
  });
}

function sourceLine(ws, text) {
  ws.addRow([]);
  const r = ws.addRow([text]);
  r.getCell(1).font = { name: "Aptos", size: 8, color: { argb: MUTED } };
  r.getCell(1).alignment = { wrapText: false };
}

export async function exportBid(bid, items, opts) {
  const ExcelJS = await loadExcel();
  const a = bid.analysis;
  const f = a.facts;
  const wb = new ExcelJS.Workbook();
  wb.creator = "VITRO Bid Check";
  wb.created = new Date();
  const now = new Date().toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
  const files = a.files.map((x) => `${x.name} (${ROLE_LABEL[x.role] || x.role})`).join("; ");
  const at = (x) => (x && x.file ? `${x.file}, p. ${x.page}${x.ocr ? " (OCR)" : ""}` : "");

  /* Summary */
  const sc = [{ header: "Item", width: 36 }, { header: "Value", width: 70 }, { header: "Source", width: 40 }];
  const ws = sheet(wb, "Summary", `Bid check: ${bid.title}`, sc);
  const sl = slccCheck(f, bid.slcc);
  const dl = deliveryCheck(f, bid.delivery);
  const reqs = a.requirements;
  const st = (i) => (items["r:" + i] || {}).status || "not-reviewed";
  const dcIdx = reqs.map((r, i) => i).filter((i) => reqs[i].dc);
  const count = (s) => dcIdx.filter((i) => st(i) === s).length;
  const rows = [
    ["Decision", `${DECISION_LABEL[bid.decision] || "Open"}${bid.decision_note ? ": " + bid.decision_note : ""}`, bid.decision_by ? `Recorded by ${bid.decision_by}` : ""],
    ...["entity", "refNo", "abcText", "funding", "slccPctText", "slccWindow", "similar", "subcontracting", "preBid", "deadline", "opening", "validity", "delivery"]
      .filter((k) => f[k])
      .map((k) => [f[k].label, f[k].value, at(f[k])]),
  ];
  if (f.slccMin) rows.push(["SLCC minimum value", peso(f.slccMin.value), `Calculated: ${f.slccMin.basis}`]);
  const e = bid.slcc || {};
  rows.push(
    ["SLCC candidate", [e.name, e.amount ? peso(e.amount) : "", e.completedOn ? "completed " + e.completedOn : ""].filter(Boolean).join(", "), e.by ? `Entered by ${e.by}` : ""],
    ["SLCC check", `${CHECK_LABEL[sl.status]}. ${sl.reasons.join(" ")}`, "Bid Check rule, from the Bid Data Sheet terms above"],
    ["Delivery check", `${CHECK_LABEL[dl.status]}. ${dl.reasons.join(" ")}${bid.delivery && bid.delivery.note ? " Note: " + bid.delivery.note : ""}`, bid.delivery && bid.delivery.by ? `Entered by ${bid.delivery.by}` : ""],
    ["Data center requirements", `${dcIdx.length} found; ${dcIdx.length - count("not-reviewed")} reviewed`, "Statement of Compliance sheet"],
    ["Comply / Partial / Not comply", `${count("comply")} / ${count("partial")} / ${count("not-comply")}`, "Statement of Compliance sheet"],
    ["To clarify", String(count("clarify")), "Statement of Compliance sheet"],
    ["Bid bulletin items", String(a.bulletins.length), "Bulletins sheet"],
  );
  const sp = opts.specs;
  if (sp && sp.sites.length) rows.push(["Sites offered", sp.sites.join(", "), sp.source]);
  addRows(ws, sc, rows);
  sourceLine(ws, `Source: ${files}. Read automatically by VITRO Bid Check and reviewed by the presales team; check each figure against the page cited. Exported ${now}.`);

  /* Statement of Compliance: the bid's Section VII form (Item, Specification, Statement
     of Compliance), prefilled from reviewed answers and, where none, from Bid Check's
     drafts. Columns after the form are internal working notes. */
  const FORM = 5;
  const fc = [
    { header: "Item", width: 11, mono: true },
    { header: "Specification", width: 64 },
    { header: "Statement of Compliance", width: 16 },
    { header: "Performance parameters offered", width: 44 },
    { header: "Supporting documents (cross-reference)", width: 36 },
    { header: "Internal: Bid Check status", width: 15 },
    { header: "Internal: answer source", width: 16 },
    { header: "Internal: reasons and note", width: 56 },
    { header: "Internal: reviewed by", width: 24 },
    { header: "Internal: DC item", width: 9 },
    { header: "Internal: Bid Check ID", width: 12, mono: true },
  ];
  const wm = sheet(wb, "Statement of Compliance", `Statement of Compliance: ${bid.title}`, fc);
  wm.getCell("A2").value = "State Comply or Not Comply for each specification, with the performance parameters and a cross-reference to the supporting document. Columns F onward are internal: delete them before submission.";
  wm.getCell("A2").font = { name: "Aptos", size: 9, italic: true, color: { argb: MUTED } };
  for (let i = FORM + 1; i <= fc.length; i++) wm.getRow(3).getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF5A5A6E" } };
  const STATEMENT = { comply: "Comply", "not-comply": "Not Comply" };
  const flags = [];
  const formRows = reqs.map((r, i) => {
    const it = items["r:" + i] || {};
    const reviewed = it.status && it.status !== "not-reviewed";
    const d = reviewed ? null : opts.draftFor ? opts.draftFor(r) : null;
    const status = reviewed ? it.status : d ? d.status : "not-reviewed";
    const evidence = reviewed ? it.evidence || [] : d ? d.evidence || [] : [];
    const params = d ? d.params || [] : [];
    const why = [...(d ? d.reasons || [] : []), it.note || ""].filter(Boolean).join("\n");
    if (r.dc && (status === "not-comply" || status === "clarify")) flags.push([r.id, STATUS_LABEL[status], why.split("\n")[0] || r.text.slice(0, 120)]);
    return [
      r.id,
      r.text,
      STATEMENT[status] || "",
      params.join("\n"),
      [...new Set(evidence.map((x) => x.name || x.path))].join("\n"),
      STATUS_LABEL[status],
      reviewed ? "Reviewed" : d ? "Draft, not reviewed" : "To fill",
      why,
      reviewed ? it.updated_by || "" : "",
      r.dc ? "Yes" : "No",
      "r:" + i,
    ];
  });
  addRows(wm, fc, formRows);
  formRows.forEach((row, k) => {
    const n = 4 + k;
    wm.getCell(n, 3).dataValidation = { type: "list", allowBlank: true, formulae: ['"Comply,Not Comply"'] };
    wm.getCell(n, 6).dataValidation = { type: "list", allowBlank: false, formulae: [`"${Object.values(STATUS_LABEL).join(",")}"`] };
    const tone = { "Not comply": "FFFDE2E2", Clarify: "FFFFF4D6", Partial: "FFFFF4D6", Comply: "FFE3F4E8" }[row[5]];
    if (tone) wm.getCell(n, 6).fill = { type: "pattern", pattern: "solid", fgColor: { argb: tone } };
  });
  wm.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + reqs.length, column: fc.length } };
  sourceLine(
    wm,
    `Source: numbered clauses in ${files}. Drafts from the VITRO site specifications table${sp && sp.sites.length ? ` (${sp.source}, for ${sp.sites.join(", ")})` : ""} and the certificate register on ${now}; a draft is a suggestion until reviewed.`,
  );

  /* Flags for the quick check */
  if (flags.length) {
    ws.addRow([]);
    const h = ws.addRow(["Flags: data center clauses drafted or marked Not comply or Clarify"]);
    h.getCell(1).font = { name: "Aptos Display", size: 12, bold: true, color: { argb: COBALT } };
    addRows(ws, sc, flags);
  }

  /* Bulletins */
  const bc = [
    { header: "No.", width: 6, mono: true },
    { header: "Query", width: 60 },
    { header: "Answer", width: 60 },
    { header: "Effect", width: 12 },
    { header: "Clauses", width: 16, mono: true },
    { header: "Source", width: 24 },
    { header: "Status", width: 13 },
  ];
  const wbul = sheet(wb, "Bulletins", `Bid bulletins: ${bid.title}`, bc);
  addRows(
    wbul,
    bc,
    a.bulletins.map((b) => [
      b.n,
      b.question,
      b.answer,
      EFFECT_LABEL[b.effect],
      b.links.map((k) => (reqs.find((r) => r.key === k) || {}).id).filter(Boolean).join(", "),
      b.page ? `${b.file}, p. ${b.page}` : b.file,
      STATUS_LABEL[(items["b:" + b.n] || {}).status || "not-reviewed"],
    ]),
  );
  sourceLine(wbul, `Source: ${a.files.filter((x) => x.role === "bulletin").map((x) => x.name).join("; ") || "no bulletin loaded"}. Effect is read from the answer wording; confirm against the bulletin.`);

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Bid check - ${bid.title.replace(/[\\/:*?"<>|]+/g, " ").slice(0, 80)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
