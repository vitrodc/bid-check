/* Reads a Statement of Compliance workbook the team completed (the one Bid Check
   exported, filled in Excel) and works out what to save for each clause.
   Rows are matched by the internal Bid Check ID column when it is still there, else by
   the Item (clause number) when that is unique. */
import { loadExcel } from "/lib/export.js";

const STATUS_BY_LABEL = { "not reviewed": "not-reviewed", comply: "comply", partial: "partial", "not comply": "not-comply", clarify: "clarify", "n/a": "na" };
const cellText = (v) => {
  if (v == null) return "";
  if (typeof v === "object") {
    if (v.richText) return v.richText.map((x) => x.text).join("");
    if (v.text) return String(v.text);
    if (v.result != null) return String(v.result);
  }
  return String(v);
};
const clean = (s) => s.replace(/\r\n?/g, "\n").trim();

/* buf: the .xlsx bytes. Returns [{ row, item, id, statement, params, docs, status, note }]. */
export async function readForm(buf) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  for (const ws of wb.worksheets) {
    // the header row: the one with an "Item" cell and a "Statement of Compliance" cell
    let head = 0;
    const col = {};
    for (let r = 1; r <= Math.min(ws.rowCount, 15) && !head; r++) {
      const cells = ws.getRow(r).values.map(cellText).map((x) => x.toLowerCase().trim());
      if (cells.includes("item") && cells.some((x) => x.startsWith("statement of compliance"))) {
        head = r;
        cells.forEach((x, i) => {
          if (x === "item") col.item = i;
          else if (x.startsWith("statement of compliance")) col.statement = i;
          else if (x.startsWith("performance parameters")) col.params = i;
          else if (x.startsWith("supporting documents")) col.docs = i;
          else if (x.includes("bid check status")) col.status = i;
          else if (x.includes("reasons and note")) col.note = i;
          else if (x.includes("bid check id")) col.id = i;
          else if (x.includes("answer source")) col.source = i;
        });
      }
    }
    if (!head) continue;
    const out = [];
    for (let r = head + 1; r <= ws.rowCount; r++) {
      const v = ws.getRow(r).values;
      const get = (k) => (col[k] ? clean(cellText(v[col[k]])) : "");
      const item = get("item");
      if (!item || item.length > 30) continue; // source lines and notes under the table
      const statement = get("statement");
      const label = get("status").toLowerCase();
      // the Statement column decides when filled; else the internal status column
      let status = /^not\s*comply$/i.test(statement) ? "not-comply" : /^comply$/i.test(statement) ? "comply" : STATUS_BY_LABEL[label] || "not-reviewed";
      if (status === "comply" && STATUS_BY_LABEL[label] === "partial") status = "partial";
      // a draft the team left as exported: the status still matches the internal column
      const untouched = /^draft/i.test(get("source")) && status === (STATUS_BY_LABEL[label] || "not-reviewed");
      out.push({ row: r, item, id: get("id"), statement, params: get("params"), docs: get("docs"), status, note: get("note"), untouched });
    }
    return { sheet: ws.name, rows: out };
  }
  return null;
}

/* Matches form rows to the bid's requirements. reqs: bid.analysis.requirements.
   Returns { matched: [{ id, r, row }], unmatched: [row] }. */
export function matchForm(form, reqs) {
  const byItem = new Map();
  reqs.forEach((r, i) => byItem.set(r.id, byItem.has(r.id) ? null : i));
  const matched = [];
  const unmatched = [];
  for (const row of form.rows) {
    let i = /^r:\d+$/.test(row.id) && reqs[Number(row.id.slice(2))] ? Number(row.id.slice(2)) : null;
    if (i === null && byItem.get(row.item) != null) i = byItem.get(row.item);
    if (i === null) unmatched.push(row);
    else matched.push({ id: "r:" + i, r: reqs[i], row });
  }
  return { matched, unmatched };
}

/* The note saved for an imported row: what the team wrote in the form. */
export function importNote(row, fileName) {
  return [
    row.statement && `Statement: ${row.statement}`,
    row.params && `Performance parameters: ${row.params.replace(/\n/g, "; ")}`,
    row.docs && `Supporting documents: ${row.docs.replace(/\n/g, "; ")}`,
    row.note && `Notes: ${row.note.replace(/\n/g, " ")}`,
    `Imported from ${fileName}.`,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 3900);
}
