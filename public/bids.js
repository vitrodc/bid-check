/* VITRO Bid Check: the bid check tab. Follows the presales qualification steps:
   1. Eligibility: SLCC (Single Largest Completed Contract) against the Bid Data Sheet.
   2. Delivery lead time against the Schedule of Requirements.
   3. Technical specifications: data center requirements reviewed one by one, with the
      bid bulletin answers alongside and evidence from the library.
   Files are read in the browser (with OCR for scanned pages); only the analysis and
   the reviewers' entries are saved. */
import { extractPages, TEXT_EXT } from "/lib/extract.js";
import {
  analyzePackage, isDc, guessRole, ROLE_LABEL, CATEGORIES, CATEGORY_BY_ID, slccCheck, deliveryCheck, parseDate, peso, OFF_THE_SHELF_DAYS,
} from "/lib/analyze.js";
import { restrictedFile } from "/lib/evidencepolicy.js";
import { matchRows, rowItem, specDraft, worse, showValue, RULES, TOPICS } from "/lib/specmatch.js";

let ctx; // { api, $, esc, me }
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" }) : "");

export const ITEM_STATUS = [
  ["not-reviewed", "Not reviewed", "none"],
  ["comply", "Comply", "ok"],
  ["partial", "Partial", "warn"],
  ["not-comply", "Not comply", "bad"],
  ["clarify", "Clarify", "warn"],
  ["na", "N/A", "none"],
];
const STATUS = Object.fromEntries(ITEM_STATUS.map(([id, label, tone]) => [id, { label, tone }]));
const CHECK_LABEL = { pass: ["Pass", "ok"], fail: ["Fail", "bad"], incomplete: ["Incomplete", "warn"], "not-entered": ["Not entered", "none"] };
const DECISION_LABEL = { open: ["Open", "none"], bid: ["Bid", "ok"], "no-bid": ["No bid", "bad"] };
const EFFECT_LABEL = { "no-change": ["No change", "none"], clarifies: ["Clarifies", "warn"], unanswered: ["Unanswered", "bad"] };
const st = (pair) => `<span class="st ${pair[1]}">${esc(pair[0])}</span>`;

const root = () => $("#bids-root");

/* ---------- routing: #bids, #bid/new, #bid/<id> ---------- */
export function initBids(c) {
  ctx = c;
  window.addEventListener("hashchange", route);
  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  document.addEventListener("input", (e) => {
    if (e.target.id === "nb-title" && draft) draft.title = e.target.value;
  });
  // drag and drop onto the new-bid drop zone
  const zone = (e) => e.target.closest && e.target.closest("#nb-drop");
  for (const type of ["dragenter", "dragover"]) {
    document.addEventListener(type, (e) => {
      if (!zone(e) || !draft || draft.reading) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      zone(e).classList.add("over");
    });
  }
  document.addEventListener("dragleave", (e) => {
    if (zone(e) && !zone(e).contains(e.relatedTarget)) zone(e).classList.remove("over");
  });
  document.addEventListener("drop", (e) => {
    const z = zone(e);
    if (!z) {
      // a file dropped anywhere else would make the browser leave the page
      if (e.dataTransfer && e.dataTransfer.types.includes("Files")) e.preventDefault();
      return;
    }
    e.preventDefault();
    z.classList.remove("over");
    if (draft && !draft.reading) addDraftFiles([...e.dataTransfer.files]);
  });
  document.addEventListener("dragover", (e) => {
    if (!zone(e) && e.dataTransfer && e.dataTransfer.types.includes("Files")) e.preventDefault();
  });
  $("#rv-q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      searchEvidence();
    }
  });
}
export function showBids() {
  route();
}
function route() {
  if ($("#bids").hidden) return;
  const h = location.hash;
  const m = h.match(/^#bid\/(\d+)$/);
  if (h === "#bid/new") return newBid();
  if (m) return openBid(Number(m[1]));
  return listBids();
}
const go = (h) => {
  if (location.hash === h) route();
  else location.hash = h;
};

/* ---------- list ---------- */
async function listBids() {
  root().innerHTML = `<p class="eyebrow">Bid check</p>
    <h1>Qualify a government bid against VITRO's capabilities</h1>
    <p class="lede">Load the bidding documents, Terms of Reference and bid bulletins. Bid Check reads them, pulls out the eligibility terms and lists every data center requirement for review.</p>
    <div class="row gap"><button class="primary" data-go="#bid/new">New bid check</button></div>
    <div id="bid-list" class="mt"><p class="meta">Loading...</p></div>`;
  let rows;
  try {
    rows = (await ctx.api("/api/bids")).results;
  } catch (e) {
    if (!$("#bid-list")) return;
    $("#bid-list").innerHTML = `<p class="error">Could not load bids: ${esc(e.message)}</p>`;
    return;
  }
  if (!$("#bid-list")) return; // the person moved on while the list loaded
  if (!rows.length) {
    $("#bid-list").innerHTML = `<div class="empty">No bid checks yet. Start one with the documents from PhilGEPS (Philippine Government Electronic Procurement System) or the procuring entity.</div>`;
    return;
  }
  $("#bid-list").innerHTML = `<div class="table-wrap"><table class="data">
    <thead><tr><th>Project</th><th>Procuring entity</th><th>ABC</th><th>Deadline</th><th>Reviewed</th><th>Flagged</th><th>Decision</th><th>Created</th></tr></thead>
    <tbody>${rows
      .map(
        (r) => `<tr>
        <td class="file"><a href="#bid/${r.id}">${esc(r.title)}</a><br><span class="muted">${esc(r.ref_no || "")}</span></td>
        <td class="file">${esc(r.entity || "")}</td>
        <td class="nowrap">${r.abc ? esc(peso(r.abc)) : ""}</td>
        <td>${esc(r.deadline || "")}</td>
        <td class="nowrap">${r.reviewed}</td>
        <td class="nowrap">${r.flagged}</td>
        <td>${st(DECISION_LABEL[r.decision] || DECISION_LABEL.open)}</td>
        <td class="file">${esc(fmtDate(r.created_at))}<br><span class="muted">${esc(r.created_by)}</span></td>
      </tr>`,
      )
      .join("")}</tbody></table></div>
    <p class="source">Source: bid checks saved in Bid Check. ABC (Approved Budget for the Contract) and deadline as read from each bid's Bid Data Sheet.</p>`;
}

/* ---------- new bid: read files, assign roles, analyse, save ---------- */
let draft = null; // { files: [{ file, role, pages, status, error, ocrPages }], analysis }

function newBid() {
  // The draft lives in memory until it is saved or cancelled, so switching tabs and
  // coming back keeps the files and anything already read.
  if (!draft) draft = { files: [], analysis: null, title: "", reading: false, progress: "", frac: 0 };
  root().innerHTML = `<p class="eyebrow">New bid check</p>
    <h1>Load the bid documents</h1>
    <p class="lede">Add the bidding documents (with the Bid Data Sheet), the Terms of Reference or Technical Specifications, and every bid bulletin issued so far. Files are read on this computer; only the analysis is saved.</p>
    <div class="card">
      <div class="drop" id="nb-drop">
        <p><b>Drop files here</b> or</p>
        <label class="ghost-file"><input type="file" id="nb-files" multiple accept="${TEXT_EXT.map((e) => "." + e).join(",")}"> Choose files</label>
        <p class="small">PDF, Word, Excel, PowerPoint or text.</p>
      </div>
      <label class="small"><input type="checkbox" id="nb-ocr" ${draft.noOcr ? "" : "checked"}> Read scanned pages with OCR (optical character recognition). Slower: a few seconds a page.</label>
      <div id="nb-table"></div>
      <div class="bar" ${draft.reading ? "" : "hidden"} id="nb-bar"><span></span></div>
      <p class="meta" id="nb-progress" aria-live="polite">${esc(draft.progress)}</p>
      <div class="row gap"><button class="primary" id="nb-read" disabled>Read files</button><button class="ghost" id="nb-cancel">Cancel</button></div>
    </div>
    <div id="nb-result"></div>`;
  renderDraftFiles();
  setProgress(draft.progress, draft.frac);
  if (draft.analysis) renderDraftResult();
}

function setProgress(text, frac) {
  draft.progress = text;
  if (frac !== undefined) draft.frac = frac;
  const p = $("#nb-progress");
  if (p) p.textContent = text;
  const bar = $("#nb-bar");
  if (bar) {
    bar.hidden = !draft.reading;
    $("span", bar).style.width = Math.round((draft.frac || 0) * 100) + "%";
  }
}

function addDraftFiles(list) {
  const skipped = [];
  for (const f of list) {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (!TEXT_EXT.includes(ext)) {
      skipped.push(f.name);
      continue;
    }
    if (!draft.files.some((x) => x.file.name === f.name && x.file.size === f.size)) draft.files.push({ file: f, role: "other" });
  }
  renderDraftFiles();
  if (skipped.length) setProgress(`Skipped ${skipped.length} file${skipped.length === 1 ? "" : "s"} Bid Check cannot read: ${skipped.join(", ")}.`);
}

function renderDraftFiles() {
  const t = $("#nb-table");
  if (!draft.files.length) return (t.innerHTML = "");
  t.innerHTML = `<div class="table-wrap mt"><table class="data"><thead><tr><th>File</th><th>Pages</th><th>Read</th><th>Treat as</th><th></th></tr></thead><tbody>${draft.files
    .map(
      (f, i) => `<tr>
      <td class="file">${esc(f.file.name)}</td>
      <td class="nowrap">${f.pages ? f.pages.length + (f.ocrPages ? ` (${f.ocrPages} by OCR)` : "") : ""}</td>
      <td>${f.status === "ok" && f.error ? `<span class="st warn">Partly read</span> <span class="muted">${esc(f.error)}</span>` : f.status === "ok" ? `<span class="st ok">Read</span>` : f.status === "scanned" ? `<span class="st warn">Scanned, no text</span>` : f.status === "error" ? `<span class="st bad">Could not read</span> <span class="muted">${esc(f.error)}</span>` : f.status === "name-only" ? `<span class="st none">Not a readable type</span>` : `<span class="st none">Waiting</span>`}</td>
      <td><select data-role="${i}" ${f.pages ? "" : "disabled"}>${Object.entries(ROLE_LABEL)
        .map(([k, l]) => `<option value="${k}" ${f.role === k ? "selected" : ""}>${esc(l)}</option>`)
        .join("")}</select></td>
      <td><button class="link" data-remove="${i}">Remove</button></td>
    </tr>`,
    )
    .join("")}</tbody></table></div>`;
  $("#nb-read").disabled = draft.reading || !draft.files.some((f) => !f.pages);
}

async function readDraft() {
  if (draft.reading) return;
  const d = draft;
  d.reading = true;
  d.noOcr = !$("#nb-ocr").checked;
  renderDraftFiles();
  window.onbeforeunload = () => "Reading in progress";
  try {
    const todo = d.files.filter((f) => !f.pages);
    for (const [k, f] of todo.entries()) {
      const r = await extractPages(f.file, {
        ocr: !d.noOcr,
        onProgress: (p) => {
          if (draft === d) setProgress(`${f.file.name}: ${p.ocr ? "OCR on" : "reading"} page ${p.page} of ${p.pages}`, (k + p.page / p.pages) / todo.length);
        },
      });
      Object.assign(f, { pages: r.pages, status: r.status, error: r.error, ocrPages: r.ocrPages || 0 });
      f.role = r.pages.length ? guessRole(f.file.name, r.pages.slice(0, 3).map((p) => p.text).join("\n")) : "other";
      if (draft === d && $("#nb-table")) renderDraftFiles();
    }
    d.reading = false;
    const warn = d.files.filter((f) => f.error).map((f) => `${f.file.name}: ${f.error}`);
    if (draft === d) setProgress(`Read ${d.files.length} file${d.files.length === 1 ? "" : "s"}. Check the "Treat as" column, then review the result below.${warn.length ? " " + warn.join(" ") : ""}`, 1);
  } catch (e) {
    d.reading = false;
    if (draft === d) setProgress("Reading stopped: " + e.message);
  } finally {
    d.reading = false;
    window.onbeforeunload = draft && draft.files.length ? () => "Bid not saved" : null;
  }
  if (draft === d && $("#nb-table")) {
    renderDraftFiles();
    analyseDraft();
  }
}

function analyseDraft() {
  const docs = draft.files.filter((f) => f.pages && f.pages.length && f.role !== "other").map((f) => ({ name: f.file.name, role: f.role, pages: f.pages }));
  const out = $("#nb-result");
  if (!docs.length) {
    draft.analysis = null;
    return (out.innerHTML = "");
  }
  const a = analyzePackage(docs);
  for (const f of draft.files.filter((x) => x.role === "other" && x.pages)) a.files.push({ name: f.file.name, role: "other", pages: f.pages.length, ocrPages: f.ocrPages });
  draft.analysis = a;
  renderDraftResult();
}

function renderDraftResult() {
  const a = draft.analysis;
  const out = $("#nb-result");
  const dc = a.requirements.filter((r) => r.dc).length;
  const factCount = Object.keys(a.facts).filter((k) => a.facts[k].label).length;
  const missing = [];
  if (!a.facts.abc) missing.push("the ABC (Approved Budget for the Contract)");
  if (!a.facts.deadline) missing.push("the bid deadline");
  if (!a.facts.slccMin) missing.push("the SLCC minimum");
  if (!a.files.some((d) => d.role === "bulletin")) missing.push("bid bulletins (none loaded)");
  out.innerHTML = `<div class="card mt">
    <h2>What Bid Check found</h2>
    <div class="summary">
      ${kpi("Eligibility terms", factCount)}${kpi("Requirements", a.requirements.length)}${kpi("Data center requirements", dc)}${kpi("Bulletin items", a.bulletins.length)}
    </div>
    ${missing.length ? `<p class="small"><span class="st warn">Not found</span> ${esc(missing.join("; "))}. Check the "Treat as" column, or enter these by hand in the bid view.</p>` : ""}
    <label class="field">Bid name <input id="nb-title" maxlength="200" value="${esc(draft.title || (a.facts.title && a.facts.title.value) || draft.files[0].file.name.replace(/\.[^.]+$/, ""))}"></label>
    <p class="error" id="nb-error" role="alert"></p>
    <div class="row gap"><button class="primary" id="nb-save">Save and start review</button></div>
  </div>`;
}
const kpi = (label, value) => `<div class="kpi"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div></div>`;

async function saveDraft() {
  const btn = $("#nb-save");
  btn.disabled = true;
  try {
    const r = await ctx.api("/api/bids", { method: "POST", body: { title: $("#nb-title").value, analysis: draft.analysis } });
    draft = null;
    window.onbeforeunload = null;
    go("#bid/" + r.id);
  } catch (e) {
    $("#nb-error").textContent = e.message;
    btn.disabled = false;
  }
}

/* ---------- bid view ---------- */
let bid = null; // the loaded bid
let items = {}; // item id -> { status, note, evidence, updated_by, updated_at }
let suggest = {}; // item id -> [library files]
let certs = null;
let specs; // newest site specifications grid; null when there is none, undefined while loading
let filt = { scope: "dc", cat: "", status: "", q: "" };

export const reqId = (i) => "r:" + i;
export const bulId = (n) => "b:" + n;

async function openBid(id) {
  root().innerHTML = `<p class="meta">Loading bid...</p>`;
  try {
    const b = await ctx.api("/api/bids/" + id);
    if (location.hash !== "#bid/" + id) return; // moved on while it loaded
    bid = b;
  } catch (e) {
    root().innerHTML = `<p class="error">Could not load this bid: ${esc(e.message)}</p><button class="ghost" data-go="#bids">Back to bids</button>`;
    return;
  }
  // tag data center items with the current rules, also for bids saved before a change
  for (const r of bid.analysis.requirements) r.dc = isDc(r.text);
  items = Object.fromEntries(bid.items.map((i) => [i.item, i]));
  suggest = {};
  filt = { scope: "dc", cat: "", status: "", q: "" };
  renderBid();
  loadCertsOnce().then(() => renderReqs());
  loadSpecsOnce().then(() => {
    renderSites();
    renderReqs();
  });
  loadSuggestions();
}

async function loadCertsOnce() {
  if (certs) return;
  try {
    certs = (await ctx.api("/api/certs")).results;
  } catch {
    certs = [];
  }
}

async function loadSpecsOnce() {
  if (specs !== undefined) return;
  try {
    specs = (await ctx.api("/api/sitespecs")).results[0] || null;
  } catch {
    specs = null;
  }
}
const specSource = () => `${specs.name}, sheet "${specs.sheet}"${specs.modified ? `, file dated ${new Date(specs.modified).toISOString().slice(0, 10)}` : ""}`;

async function loadSuggestions() {
  const want = bid.analysis.requirements.map((r, i) => ({ key: reqId(i), terms: r.query })).filter((q) => q.terms && q.terms.length);
  for (let i = 0; i < want.length; i += 100) {
    try {
      const r = await ctx.api("/api/search/batch", { method: "POST", body: { queries: want.slice(i, i + 100) } });
      Object.assign(suggest, r.results);
    } catch {
      return;
    }
  }
  renderReqs();
}

const A = () => bid.analysis;
const F = () => bid.analysis.facts;
const deadlineDate = () => (F().deadline ? parseDate(F().deadline.value) : null);
const srcOf = (f) => (f && f.file ? `${f.file}, p. ${f.page}${f.ocr ? ", read by OCR" : ""}` : "");

function renderBid() {
  const a = A();
  const f = F();
  root().innerHTML = `<div class="row between">
      <div><p class="eyebrow">Bid check</p><h1>${esc(bid.title)}</h1>
      <p class="small">${esc([f.entity && f.entity.value, f.refNo && f.refNo.value].filter(Boolean).join(" · "))}</p></div>
      <div class="row gap"><button class="ghost" data-go="#bids">All bids</button><button class="ghost" id="bid-export">Export to Excel</button><label class="ghost button" title="Load the Statement of Compliance the team completed">Import completed form<input type="file" id="bid-import" accept=".xlsx" hidden></label>${
        ctx.me.editor || bid.created_by === ctx.me.email ? `<button class="ghost danger" id="bid-delete">Delete</button>` : ""
      }</div>
    </div>
    <div id="bid-summary"></div>
    <section class="step" aria-labelledby="s1"><p class="eyebrow">Step 1</p><h2 id="s1">Eligibility</h2><div id="bid-facts"></div><div id="bid-slcc"></div></section>
    <section class="step" aria-labelledby="s2"><p class="eyebrow">Step 2</p><h2 id="s2">Delivery lead time</h2><div id="bid-delivery"></div></section>
    <section class="step" aria-labelledby="s3"><p class="eyebrow">Step 3</p><h2 id="s3">Technical specifications</h2>
      <p class="small">Numbered clauses from the Terms of Reference or Section VII. Data center items are those on facility, space and DR (disaster recovery) seats, location, power, security, connectivity and certifications. Unclear items go to the pre-bid conference or a written query: mark them Clarify.</p>
      <div id="bid-sites"></div><div class="filters" id="req-filters"></div><div id="bid-reqs"></div></section>
    <section class="step" aria-labelledby="s4"><p class="eyebrow">Bid bulletins</p><h2 id="s4">Queries and answers</h2><div id="bid-bulletins"></div></section>
    <p class="source">Sources: ${esc(a.files.map((x) => `${x.name} (${ROLE_LABEL[x.role] || x.role}, ${x.pages} pages${x.ocrPages ? `, ${x.ocrPages} read by OCR` : ""})`).join("; "))}. Read automatically: check each figure against the page cited before relying on it. Created by ${esc(bid.created_by)}, ${esc(fmtDate(bid.created_at))}.</p>`;
  renderSummary();
  renderFacts();
  renderSlcc();
  renderDelivery();
  renderSites();
  renderFilters();
  renderReqs();
  renderBulletins();
}

/* The drafting rules, listed for presales to review. */
function rulesList() {
  const figures = TOPICS.filter((t) => t.cmp).map((t) => `<li><b>${esc(t.label)}</b>: the clause's figure against the site's value</li>`);
  const caps = RULES.map((r) => `<li><b>${esc(r.label)}</b>: ${esc(r.evidence)}</li>`);
  return `<details class="rules"><summary>How drafts are made</summary>
    <p class="small">A draft appears when every chosen site gives a clear answer. Yes in the table drafts Comply; No or Not available drafts Not comply; Optional, Negotiable, Customizeable or extra charge drafts Clarify. With several sites, the draft follows the weakest. TIA-942 design certification counts as compliance; Uptime "Tier III equivalent" drafts Clarify. Certifications a clause names are checked in the table for each site and in the certificate register for expiry.</p>
    <p class="small"><b>Figures compared</b></p><ul class="small">${figures.join("")}</ul>
    <p class="small"><b>Clause wording and what proves it</b></p><ul class="small">${caps.join("")}</ul>
  </details>`;
}

function renderSites() {
  const el = $("#bid-sites");
  if (!el) return;
  if (specs === undefined) {
    el.innerHTML = `<p class="meta">Loading site specifications...</p>`;
    return;
  }
  if (!specs) {
    el.innerHTML = `<p class="small"><span class="st none">No site specifications</span> Sync the presales Specifications folder in Sources so the specifications table can be read site by site.</p>`;
    return;
  }
  const chosen = bid.sites || [];
  const scores = siteScores();
  const missing = chosen.filter((x) => !specs.sites.includes(x));
  el.innerHTML = `<fieldset class="card sites"><legend>Sites to offer</legend>
    <div class="row gap wrap">${specs.sites
      .map((x) => `<label class="check-inline"><input type="checkbox" data-site="${esc(x)}" ${chosen.includes(x) ? "checked" : ""}> ${esc(x)} <span class="score" title="Drafts if offered alone: Comply / Clarify / Not comply">${scores[x].comply} ✓ ${scores[x].clarify} ? ${scores[x]["not-comply"]} ✗</span></label>`)
      .join("")}</div>
    <p class="small">${chosen.length ? `Each clause shows these sites' values and, where the clause states a figure, a draft answer. With more than one site, the draft follows the weakest.` : "Pick the sites to offer to see their values against each clause."}${
      missing.length ? ` <span class="st warn">Not in the current table</span> ${esc(missing.join(", "))}.` : ""
    }</p>
    <p class="source">Source: ${esc(specSource())}. Capacity and customer rows are left out of the bid check and its export.</p>
    ${rulesList()}
  </fieldset>`;
}

function counts() {
  const reqs = A().requirements;
  const scope = reqs.map((r, i) => ({ r, i })).filter((x) => x.r.dc);
  const c = { total: scope.length, reviewed: 0 };
  for (const [s] of ITEM_STATUS) c[s] = 0;
  for (const x of scope) {
    const s = (items[reqId(x.i)] || {}).status || "not-reviewed";
    c[s]++;
    if (s !== "not-reviewed") c.reviewed++;
  }
  return c;
}

function renderSummary() {
  const sl = slccCheck(F(), bid.slcc);
  const dl = deliveryCheck(F(), bid.delivery);
  const c = counts();
  const d = DECISION_LABEL[bid.decision] || DECISION_LABEL.open;
  $("#bid-summary").innerHTML = `<div class="card">
    <div class="summary">
      <div class="kpi"><div class="label">Eligibility (SLCC)</div><div>${st(CHECK_LABEL[sl.status])}</div></div>
      <div class="kpi"><div class="label">Delivery</div><div>${st(CHECK_LABEL[dl.status])}</div></div>
      ${kpi("DC requirements reviewed", `${c.reviewed} / ${c.total}`)}${kpi("Not comply", c["not-comply"])}${kpi("Partial", c.partial)}${kpi("To clarify", c.clarify)}
    </div>
    <form id="decision-form" class="decision">
      <label class="field">Decision <select name="decision">${Object.entries(DECISION_LABEL)
        .map(([k, [l]]) => `<option value="${k}" ${bid.decision === k ? "selected" : ""}>${esc(l)}</option>`)
        .join("")}</select></label>
      <label class="field grow">Reason <input name="decision_note" maxlength="2000" value="${esc(bid.decision_note || "")}" placeholder="Why bid or not"></label>
      <button class="primary">Save decision</button>
    </form>
    <p class="small">${bid.decision_by ? `Decision by ${esc(bid.decision_by)}, ${esc(fmtDate(bid.decision_at))}. Current: ${st(d)}` : "No decision recorded."}</p>
  </div>`;
}

const FACT_ROWS = [
  ["entity"], ["title"], ["refNo"], ["abcText"], ["funding"], ["slccPctText"], ["slccWindow"], ["similar"], ["subcontracting"],
  ["preBid"], ["deadline"], ["opening"], ["validity"], ["delivery"],
];
function renderFacts() {
  const f = F();
  const rows = FACT_ROWS.map(([k]) => f[k]).filter(Boolean);
  const min = f.slccMin;
  $("#bid-facts").innerHTML = `<div class="table-wrap"><table class="data facts"><thead><tr><th>Term</th><th>As written in the documents</th><th>Source</th></tr></thead><tbody>
    ${rows.map((x) => `<tr><td class="file">${esc(x.label)}</td><td class="file">${esc(x.value)}</td><td class="file muted">${esc(srcOf(x))}</td></tr>`).join("")}
    ${min ? `<tr><td class="file">SLCC minimum value</td><td class="nowrap">${esc(peso(min.value))}</td><td class="file muted">Calculated: ${esc(min.basis)}</td></tr>` : ""}
    </tbody></table></div>
    ${rows.length < 6 ? `<p class="small"><span class="st warn">Few terms found</span> The Bid Data Sheet may be missing or scanned. Check the documents by hand.</p>` : ""}`;
}

function renderSlcc() {
  const e = bid.slcc || {};
  const r = slccCheck(F(), bid.slcc);
  const yn = (name, v) =>
    `<select name="${name}">${[["", "Not sure"], ["yes", "Yes"], ["no", "No"]].map(([k, l]) => `<option value="${k}" ${v === k ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  $("#bid-slcc").innerHTML = `<form id="slcc-form" class="card mt">
    <h3>VITRO's SLCC (Single Largest Completed Contract) candidate</h3>
    <div class="grid4">
      <label class="field wide">Contract <input name="name" maxlength="300" value="${esc(e.name || "")}" placeholder="Client and contract name"></label>
      <label class="field">Contract amount (PHP) <input name="amount" inputmode="decimal" value="${esc(e.amount || "")}"></label>
      <label class="field">Completed on <input name="completedOn" type="date" value="${esc(e.completedOn || "")}"></label>
      <label class="field">Fully completed? ${yn("completed", e.completed || "")}</label>
      <label class="field">Similar to the BDS definition? ${yn("similar", e.similar || "")}</label>
    </div>
    <div class="row gap"><button class="primary">Save and check</button>${e.by ? `<span class="small">Last entered by ${esc(e.by)}</span>` : ""}</div>
    <div class="check">${st(CHECK_LABEL[r.status])}<ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
  </form>`;
}

function renderDelivery() {
  const e = bid.delivery || {};
  const r = deliveryCheck(F(), bid.delivery);
  const days = F().deliveryDays;
  $("#bid-delivery").innerHTML = `<form id="delivery-form" class="card">
    <p class="small">Allowed by the documents: ${days ? `<b>${esc(days.value)} calendar days</b> (${esc(srcOf(days))})` : "<span class=\"st warn\">Not found</span> check Section VI by hand"}. Presales guidance: about ${OFF_THE_SHELF_DAYS} calendar days for off-the-shelf items; customised work needs its own estimate.</p>
    <div class="grid4">
      <label class="field">Scope <select name="type">${[["", "Not assessed"], ["off-the-shelf", "Off-the-shelf"], ["custom", "Needs customisation"]]
        .map(([k, l]) => `<option value="${k}" ${e.type === k ? "selected" : ""}>${l}</option>`)
        .join("")}</select></label>
      <label class="field">VITRO lead time (calendar days) <input name="leadDays" inputmode="numeric" value="${esc(e.leadDays || "")}" placeholder="${OFF_THE_SHELF_DAYS} if off-the-shelf"></label>
      <label class="field wide">Note <input name="note" maxlength="500" value="${esc(e.note || "")}"></label>
    </div>
    <div class="row gap"><button class="primary">Save and check</button></div>
    <div class="check">${st(CHECK_LABEL[r.status])}<ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
  </form>`;
}

function renderFilters() {
  const usedCats = new Set(A().requirements.flatMap((r) => r.categories));
  $("#req-filters").innerHTML = `
    <label class="field">Show <select id="f-scope"><option value="dc">Data center items</option><option value="all">All requirements</option></select></label>
    <label class="field">Category <select id="f-cat"><option value="">All categories</option>${CATEGORIES.filter((c) => usedCats.has(c.id))
      .map((c) => `<option value="${c.id}">${esc(c.label)}</option>`)
      .join("")}</select></label>
    <label class="field">Status <select id="f-status"><option value="">Any status</option>${ITEM_STATUS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select></label>
    <label class="field grow">Find <input id="f-q" type="search" placeholder="Clause or words"></label>`;
  $("#f-scope").value = filt.scope;
  $("#f-cat").value = filt.cat;
  $("#f-status").value = filt.status;
  $("#f-q").value = filt.q;
  $("#f-q").addEventListener("input", (e) => {
    filt.q = e.target.value;
    renderReqs();
  });
}

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
export function certStatus(std, certRows, deadline) {
  const n = norm(std).replace(/^isoiec/, "iso");
  const hits = certRows.filter((c) => c.standard && norm(c.standard).replace(/^isoiec/, "iso").replace(/^ansi/, "").includes(n));
  const file = (c) => ({ source: c.source, path: c.path, name: c.name });
  if (!hits.length) return { kind: "missing", tone: "bad", label: `${std}: not in the register` };
  // confirmed certificates first; clean automatic reads count too, labelled as such
  const usable = hits.filter((c) => c.confirmed_at || c.auto).sort((a, b) => !!b.confirmed_at - !!a.confirmed_at);
  const ref = deadline || new Date();
  const valid = usable.filter((c) => !c.expires || new Date(c.expires + "T23:59:59") >= ref);
  const how = (c) => (c.confirmed_at ? "" : " (read automatically)");
  if (valid.length) {
    const best = valid.sort((a, b) => !!b.confirmed_at - !!a.confirmed_at || (b.expires || "9999").localeCompare(a.expires || "9999"))[0];
    return { kind: "valid", auto: !best.confirmed_at, tone: "ok", label: `${std}: on file${how(best)}${best.expires ? ", valid to " + best.expires : ""}`, url: best.url, file: file(best) };
  }
  if (usable.length) return { kind: "expired", tone: "bad", label: `${std}: on file${how(usable[0])}, expires before the ${deadline ? "bid deadline" : "current date"}`, url: usable[0].url, file: file(usable[0]) };
  const best = hits.sort((a, b) => (b.expires || "").localeCompare(a.expires || ""))[0];
  return { kind: "unconfirmed", tone: "warn", label: `${std}: on file, not yet confirmed`, url: best.url, file: file(best) };
}

/* A draft answer for a clause that names a certification standard, from the certificate
   register. Only a suggestion: nothing is saved until a reviewer accepts it. */
export function draftAnswer(r, certRows, deadline) {
  if (!certRows || !r.standards || !r.standards.length) return null;
  const cs = r.standards.map((s) => certStatus(s, certRows, deadline));
  const labels = cs.map((x) => x.label).join("; ");
  const evidence = cs.filter((x) => x.file).map((x) => x.file);
  const eq = /\bequivalent\b/i.test(r.text) ? " The clause accepts an equivalent certification." : "";
  if (cs.some((x) => x.kind === "missing"))
    return { status: "clarify", evidence, note: `Draft from the certificate register: ${labels}. Check whether VITRO holds this certification.${eq}` };
  if (cs.some((x) => x.kind === "expired"))
    return { status: "not-comply", evidence, note: `Draft from the certificate register: ${labels}. Renewal is needed before the bid deadline.${eq}` };
  if (cs.some((x) => x.kind === "unconfirmed"))
    return { status: "comply", evidence, note: `Draft from the certificate register: ${labels}. Confirm the certificate and its scope before submission.` };
  const auto = cs.some((x) => x.auto) ? " Read automatically from the certificate file: spot-check it before submission." : "";
  return { status: "comply", evidence, note: `Draft from the certificate register: ${labels}. Check that the certificate's scope covers the proposed site.${auto}` };
}

/* The draft for a clause: the certificate register and the site specifications, the
   worse status of the two, with both notes. */
function draftFor(r) {
  const c = certs ? draftAnswer(r, certs, deadlineDate()) : null;
  let s = specs && r.dc ? specDraft(r.text, specs, bid.sites || [], specSource(), { standards: r.standards, certs: certs || [] }) : null;
  if (s) s = { ...s, evidence: [{ source: specs.source, path: specs.path, name: specs.name }, ...s.files] };
  const certReasons = (d) => (d ? [d.note.replace(/^Draft from the certificate register:\s*/, "").split(/\.\s/)[0]] : []);
  if (s) s.params = specParams(s);
  if (c && !s) return { ...c, reasons: certReasons(c), params: certReasons(c) };
  if (!c) return s;
  return {
    status: worse(c.status, s.status),
    note: c.note + "\n" + s.note,
    evidence: [...c.evidence, ...s.evidence],
    reasons: [...s.reasons, ...certReasons(c)],
    params: [...s.params, ...certReasons(c)],
  };
}

/* "Performance parameters offered" for the Statement of Compliance: the chosen sites'
   values behind each check, as written in the table. */
function specParams(d) {
  const one = (bid.sites || []).length === 1;
  return d.checks.map((c) => `${c.label}: ${c.results.map((r) => `${one ? "" : r.site + " "}${showValue(r.value) || r.have || "no value"}`).join("; ")}`);
}

/* How each site in the table would fare on this bid: draft counts over the data center
   clauses, as if it were the only site offered. */
function siteScores() {
  const reqs = A().requirements.filter((r) => r.dc);
  const out = {};
  for (const site of specs.sites) {
    const n = { comply: 0, clarify: 0, "not-comply": 0 };
    for (const r of reqs) {
      const d = specDraft(r.text, specs, [site], "", { standards: r.standards, certs: certs || [] });
      if (d && d.status in n) n[d.status]++;
    }
    out[site] = n;
  }
  return out;
}

function specCell(r) {
  if (!specs || !r.dc || !(bid.sites || []).length) return "";
  return matchRows(r.text, specs, 4)
    .map(
      (row) =>
        `<div class="spec"><span class="muted">${esc(rowItem(row))}:</span> ${bid.sites
          .map((x) => `${esc(x)} <b>${esc(showValue(row.values[x]) || "no value")}</b>`)
          .join(" · ")}</div>`,
    )
    .join("");
}

function visibleReqs() {
  const q = filt.q.trim().toLowerCase();
  return A()
    .requirements.map((r, i) => ({ r, i }))
    .filter(({ r, i }) => {
      if (filt.scope === "dc" && !r.dc) return false;
      if (filt.cat && !r.categories.includes(filt.cat)) return false;
      if (filt.status && ((items[reqId(i)] || {}).status || "not-reviewed") !== filt.status) return false;
      if (q && !(r.id.toLowerCase().startsWith(q) || r.text.toLowerCase().includes(q))) return false;
      return true;
    });
}

function statusSelect(id) {
  const cur = (items[id] || {}).status || "not-reviewed";
  return `<select class="status s-${STATUS[cur].tone}" data-item="${esc(id)}" aria-label="Status">${ITEM_STATUS.map(([k, l]) => `<option value="${k}" ${k === cur ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
}

function evidenceCell(id) {
  const it = items[id] || {};
  const att = (it.evidence || []).map((e) => `<a href="${esc(fileLink(e))}" target="_blank" rel="noopener">${esc(e.name || e.path)}</a>`);
  const sug = (suggest[id] || []).filter((s) => !(it.evidence || []).some((e) => e.path === s.path && e.source === s.source));
  return `${att.length ? `<div>${att.join("<br>")}</div>` : ""}${
    sug.length ? `<div class="muted small">Suggested: ${sug.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>`).join(", ")}</div>` : ""
  }`;
}
function fileLink(e) {
  const s = (ctx.sources() || []).find((x) => x.id === e.source);
  return s ? s.web + "/" + e.path.split("/").map(encodeURIComponent).join("/") + "?web=1" : "#";
}

function pendingDrafts() {
  return A()
    .requirements.map((r, i) => ({ id: reqId(i), d: (items[reqId(i)] || {}).status && items[reqId(i)].status !== "not-reviewed" ? null : draftFor(r) }))
    .filter((x) => x.d);
}
function suggestCell(r, id) {
  const cur = (items[id] || {}).status || "not-reviewed";
  const d = cur === "not-reviewed" ? draftFor(r) : null;
  if (!d) return "";
  return `<div class="suggest"><span class="st ${STATUS[d.status].tone}">Draft: ${esc(STATUS[d.status].label)}</span> <button class="link" data-accept="${esc(id)}">Accept</button>${
    (d.reasons || []).length ? `<ul class="why">${d.reasons.slice(0, 3).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""
  }</div>`;
}
async function acceptDrafts(ids) {
  for (const id of ids) {
    const r = A().requirements[Number(id.slice(2))];
    const d = draftFor(r);
    if (!d) continue;
    const cur = items[id] || {};
    const evidence = [...(cur.evidence || [])];
    for (const e of d.evidence) if (!evidence.some((x) => x.source === e.source && x.path === e.path)) evidence.push(e);
    await saveItem(id, { status: d.status, note: cur.note ? cur.note + "\n" + d.note : d.note, evidence });
  }
}

function renderReqs() {
  const el = $("#bid-reqs");
  if (!el || !bid) return;
  const rows = visibleReqs();
  const dl = deadlineDate();
  const c = counts();
  if (!rows.length) {
    el.innerHTML = `<div class="empty">${A().requirements.length ? "No requirements match these filters." : "No numbered requirements were found. Check that the Terms of Reference is loaded and marked as such."}</div>`;
    return;
  }
  const pend = pendingDrafts();
  el.innerHTML = `<p class="meta">${rows.length} shown. Data center items reviewed: ${c.reviewed} of ${c.total}.${
    pend.length ? ` ${pend.length} draft answer${pend.length === 1 ? "" : "s"} from the certificate register and site specifications. <button class="link" id="accept-all">Accept all drafts</button>` : ""}${
    specs && !(bid.sites || []).length ? ` <span class="st warn">No sites chosen</span> Pick the sites to offer above to get drafts from the specifications table.` : ""
  }</p>
  <div class="table-wrap"><table class="data reqs"><thead><tr><th>Clause</th><th>Requirement</th><th>Bulletins, certificates and site values</th><th>Evidence</th><th>Status</th></tr></thead><tbody>
  ${rows
    .map(({ r, i }) => {
      const id = reqId(i);
      const it = items[id] || {};
      const bul = (r.bulletins || []).map((n) => `<a href="#" data-bul="${n}">Bulletin item ${n}</a>`);
      const cs = certs ? r.standards.map((s) => certStatus(s, certs, dl)) : [];
      return `<tr id="row-${esc(id)}">
        <td class="nowrap">${esc(r.id)}</td>
        <td class="file req">${esc(r.text)}<div class="muted small">${esc(r.file)}, p. ${r.page}${r.ocr ? ", read by OCR" : ""}${r.categories.length ? " · " + esc(r.categories.map((k) => CATEGORY_BY_ID[k].label).join(", ")) : ""}</div>
          ${it.note ? `<div class="note">${esc(it.note)}</div>` : ""}</td>
        <td class="file">${bul.join("<br>")}${cs.map((x) => `<div><span class="st ${x.tone}">${esc(x.label)}</span></div>`).join("")}${specCell(r)}</td>
        <td class="file">${evidenceCell(id)}</td>
        <td>${statusSelect(id)}<br><button class="link" data-review="${esc(id)}">Note and evidence</button>${it.updated_by ? `<div class="muted small">${esc(it.updated_by)}</div>` : ""}${suggestCell(r, id)}</td>
      </tr>`;
    })
    .join("")}</tbody></table></div>`;
}

function renderBulletins() {
  const bs = A().bulletins;
  const el = $("#bid-bulletins");
  if (!bs.length) {
    el.innerHTML = `<div class="empty">No bid bulletin loaded. Add the Supplemental Bid Bulletins to a new bid check when they are issued; answers there amend the documents.</div>`;
    return;
  }
  const reqs = A().requirements;
  const keyToIdx = new Map(reqs.map((r, i) => [r.key, i]));
  const dcLinked = bs.filter((b) => b.links.some((k) => reqs[keyToIdx.get(k)] && reqs[keyToIdx.get(k)].dc) || b.categories.some((c) => CATEGORY_BY_ID[c] && CATEGORY_BY_ID[c].dc));
  el.innerHTML = `<p class="meta">${bs.length} items. ${dcLinked.length} touch data center requirements. ${bs.filter((b) => b.effect === "unanswered").length} unanswered.</p>
  <label class="field"><input type="checkbox" id="bul-dc" checked> Only items that touch data center requirements</label>
  <div class="table-wrap"><table class="data bul"><thead><tr><th>No.</th><th>Query</th><th>Answer</th><th>Effect</th><th>Clauses</th><th>Status</th></tr></thead><tbody>
  ${bs
    .map((b) => {
      const id = bulId(b.n);
      const dc = dcLinked.includes(b);
      const links = b.links.map((k) => keyToIdx.get(k)).filter((x) => x !== undefined);
      return `<tr id="bul-${b.n}" data-dc="${dc ? 1 : 0}" ${dc ? "" : "hidden"}>
        <td class="nowrap">${b.n}</td>
        <td class="file">${esc(b.question)}<div class="muted small">${esc(b.file)}${b.page ? ", p. " + b.page : ""}</div></td>
        <td class="file">${esc(b.answer)}</td>
        <td>${st(EFFECT_LABEL[b.effect])}</td>
        <td class="file">${links.map((i) => `<a href="#" data-req="${i}">${esc(reqs[i].id)}</a>`).join("<br>")}</td>
        <td>${statusSelect(id)}</td>
      </tr>`;
    })
    .join("")}</tbody></table></div>`;
}

/* ---------- review dialog ---------- */
function openReview(id) {
  const i = Number(id.slice(2));
  const r = A().requirements[i];
  const it = items[id] || { status: "not-reviewed", note: "", evidence: [] };
  const dlg = $("#review-dialog");
  dlg.dataset.id = id;
  dlg.evidence = [...(it.evidence || [])];
  $("#rv-title").textContent = `Clause ${r.id}`;
  $("#rv-text").textContent = r.text;
  $("#rv-src").textContent = `${r.file}, p. ${r.page}${r.ocr ? ", read by OCR: check the wording against the page" : ""}`;
  const f = $("#review-form");
  f.elements.status.value = it.status || "not-reviewed";
  f.elements.note.value = it.note || "";
  $("#rv-q").value = (r.query || []).join(" ");
  $("#rv-error").textContent = "";
  renderEvidencePicker(suggest[id] || []);
  dlg.showModal();
}
function renderEvidencePicker(found) {
  const dlg = $("#review-dialog");
  const ev = dlg.evidence;
  $("#rv-attached").innerHTML = ev.length
    ? ev.map((e, k) => `<li><a href="${esc(fileLink(e))}" target="_blank" rel="noopener">${esc(e.name || e.path)}</a> <button type="button" class="link" data-ev-remove="${k}">Remove</button></li>`).join("")
    : `<li class="muted">None attached.</li>`;
  const rest = found.filter((s) => !ev.some((e) => e.path === s.path && e.source === s.source));
  dlg.found = rest;
  $("#rv-found").innerHTML = rest.length
    ? rest.map((s, k) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a> <span class="muted small">${esc(s.path)}</span> <button type="button" class="link" data-ev-add="${k}">Attach</button></li>`).join("")
    : `<li class="muted">No matching files in the library.</li>`;
}
async function searchEvidence() {
  const q = $("#rv-q").value.trim();
  if (!q) return renderEvidencePicker([]);
  try {
    const r = await ctx.api("/api/search?" + new URLSearchParams({ q }));
    renderEvidencePicker(r.results.filter((x) => !restrictedFile(x.path)).slice(0, 10));
  } catch (e) {
    $("#rv-error").textContent = e.message;
  }
}
async function saveReview(ev) {
  const action = ev.submitter && ev.submitter.value;
  if (action === "cancel") return;
  ev.preventDefault();
  const dlg = $("#review-dialog");
  const f = ev.target;
  try {
    await saveItem(dlg.dataset.id, { status: f.elements.status.value, note: f.elements.note.value, evidence: dlg.evidence });
    dlg.close();
  } catch (e) {
    $("#rv-error").textContent = e.message;
  }
}

/* Loads the Statement of Compliance the team completed in Excel and saves its answers,
   after showing what will change. */
async function importForm(file) {
  let form;
  try {
    const { readForm } = await import("/lib/importform.js");
    form = await readForm(await file.arrayBuffer());
  } catch (err) {
    return alert("Could not read the workbook: " + err.message);
  }
  if (!form) return alert(`No Statement of Compliance found in ${file.name}. The sheet needs a header row with "Item" and "Statement of Compliance".`);
  const { matchForm, importNote } = await import("/lib/importform.js");
  const { matched, unmatched } = matchForm(form, A().requirements);
  const changes = matched
    .map((m) => ({ ...m, note: importNote(m.row, file.name), cur: items[m.id] || {} }))
    .filter((m) => m.row.status !== "not-reviewed" && (m.row.status !== (m.cur.status || "not-reviewed") || m.note !== (m.cur.note || "")));
  const by = (st) => changes.filter((m) => m.row.status === st).length;
  const blank = matched.filter((m) => m.row.status === "not-reviewed").length;
  const msg = [
    `${file.name}, sheet "${form.sheet}": ${form.rows.length} rows.`,
    `${matched.length} matched to clauses of this bid${unmatched.length ? `; ${unmatched.length} not matched (${unmatched.slice(0, 5).map((x) => x.item).join(", ")}${unmatched.length > 5 ? ", ..." : ""})` : ""}.`,
    `${changes.length} answers to save: ${by("comply")} Comply, ${by("not-comply")} Not comply, ${by("partial")} Partial, ${by("clarify")} Clarify, ${by("na")} N/A.`,
    changes.some((m) => m.row.untouched) ? `${changes.filter((m) => m.row.untouched).length} of them are Bid Check drafts left as exported; they are saved as the team's answers.` : "",
    blank ? `${blank} rows have no statement and are left as they are.` : "",
    "Each answer is saved under your name with the statement, parameters and documents in its note. Continue?",
  ].filter(Boolean).join("\n");
  if (!changes.length) return alert(msg.replace(/Continue\?$/, "Nothing to save."));
  if (!confirm(msg)) return;
  let done = 0;
  try {
    for (const m of changes) {
      await saveItem(m.id, { status: m.row.status, note: m.note, evidence: m.cur.evidence || [] });
      done++;
    }
    alert(`Imported ${done} answers from ${file.name}.`);
  } catch (err) {
    alert(`Stopped after ${done} of ${changes.length} answers: ${err.message}. Import the file again to finish; saved answers are kept.`);
  }
  renderSummary();
  renderReqs();
}

async function saveItem(id, patch) {
  const cur = items[id] || { status: "not-reviewed", note: "", evidence: [] };
  const body = { status: patch.status ?? cur.status, note: patch.note ?? cur.note ?? "", evidence: (patch.evidence ?? cur.evidence ?? []).map((e) => ({ source: e.source, path: e.path, name: e.name })) };
  const r = await ctx.api(`/api/bids/${bid.id}/items/${encodeURIComponent(id)}`, { method: "PUT", body });
  items[id] = { item: id, status: body.status, note: body.note, evidence: r.evidence, updated_by: r.updated_by, updated_at: r.updated_at };
  renderSummary();
  if (id.startsWith("r:")) renderReqs();
}

/* ---------- events ---------- */
function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function onClick(e) {
  const t = e.target.closest("[data-go],[data-remove],[data-review],[data-bul],[data-req],[data-ev-add],[data-ev-remove],[data-accept],#accept-all,#nb-read,#nb-save,#nb-cancel,#bid-export,#bid-delete,#rv-search");
  if (!t || !root() || !root().contains(t) && !$("#review-dialog").contains(t)) return;
  if (t.dataset.go) return go(t.dataset.go);
  if (t.id === "nb-read") return readDraft();
  if (t.id === "nb-cancel") {
    if (draft && draft.files.length && !confirm("Discard the files loaded for this bid check?")) return;
    draft = null;
    window.onbeforeunload = null;
    return go("#bids");
  }
  if (t.id === "nb-save") return saveDraft();
  if (t.dataset.remove) {
    draft.files.splice(Number(t.dataset.remove), 1);
    renderDraftFiles();
    return analyseDraft();
  }
  if (t.dataset.review) return openReview(t.dataset.review);
  if (t.dataset.bul) {
    e.preventDefault();
    const row = $("#bul-" + t.dataset.bul);
    if (row) {
      row.hidden = false;
      row.scrollIntoView({ behavior: "smooth", block: "center" });
      row.classList.add("flash");
      setTimeout(() => row.classList.remove("flash"), 1600);
    }
    return;
  }
  if (t.dataset.req) {
    e.preventDefault();
    filt = { scope: "all", cat: "", status: "", q: A().requirements[Number(t.dataset.req)].id };
    renderFilters();
    renderReqs();
    $("#s3").scrollIntoView({ behavior: "smooth" });
    return;
  }
  const dlg = $("#review-dialog");
  if (t.dataset.evAdd) {
    dlg.evidence.push(dlg.found[Number(t.dataset.evAdd)]);
    return renderEvidencePicker(dlg.found);
  }
  if (t.dataset.evRemove) {
    dlg.evidence.splice(Number(t.dataset.evRemove), 1);
    return renderEvidencePicker(dlg.found || []);
  }
  if (t.id === "rv-search") return searchEvidence();
  if (t.dataset.accept || t.id === "accept-all") {
    const ids = t.dataset.accept ? [t.dataset.accept] : pendingDrafts().map((x) => x.id);
    if (t.id === "accept-all" && !confirm(`Accept ${ids.length} draft answers? Each one is saved under your name and can be changed later.`)) return;
    t.disabled = true;
    try {
      await acceptDrafts(ids);
    } catch (err) {
      alert("Not saved: " + err.message);
      t.disabled = false;
    }
    return;
  }
  if (t.id === "bid-export") {
    t.disabled = true;
    try {
      const { exportBid } = await import("/lib/export.js");
      await exportBid(bid, items, {
        certs: certs || [],
        certStatus,
        deadline: deadlineDate(),
        fileLink,
        specs: specs ? { source: specSource(), sites: bid.sites || [], rows: (r) => (r.dc ? matchRows(r.text, specs, 4) : []), rowItem, showValue } : null,
        draftFor,
      });
    } catch (err) {
      alert("Export failed: " + err.message);
    } finally {
      t.disabled = false;
    }
    return;
  }
  if (t.id === "bid-delete") {
    if (!confirm(`Delete the bid check "${bid.title}" and all review entries? This cannot be undone.`)) return;
    try {
      await ctx.api("/api/bids/" + bid.id, { method: "DELETE" });
      go("#bids");
    } catch (err) {
      alert(err.message);
    }
  }
}

async function onChange(e) {
  const t = e.target;
  if (!root() || !root().contains(t)) return;
  if (t.id === "nb-files") {
    addDraftFiles([...t.files]);
    t.value = "";
    return;
  }
  if (t.dataset.role !== undefined) {
    draft.files[Number(t.dataset.role)].role = t.value;
    return analyseDraft();
  }
  if (t.dataset.item) {
    const id = t.dataset.item;
    t.disabled = true;
    try {
      await saveItem(id, { status: t.value });
      if (id.startsWith("b:")) t.className = `status s-${STATUS[t.value].tone}`;
    } catch (err) {
      alert("Not saved: " + err.message);
      t.value = (items[id] || {}).status || "not-reviewed";
    } finally {
      t.disabled = false;
    }
    return;
  }
  if (t.dataset.site !== undefined) {
    const boxes = [...root().querySelectorAll("[data-site]")];
    const sites = boxes.filter((x) => x.checked).map((x) => x.dataset.site);
    boxes.forEach((x) => (x.disabled = true));
    try {
      await ctx.api("/api/bids/" + bid.id, { method: "PATCH", body: { sites } });
      bid.sites = sites;
    } catch (err) {
      alert("Not saved: " + err.message);
    }
    renderSites();
    renderReqs();
    return;
  }
  if (t.id === "bid-import") {
    const file = t.files[0];
    t.value = "";
    if (file) await importForm(file);
    return;
  }
  if (t.id === "f-scope" || t.id === "f-cat" || t.id === "f-status") {
    filt[t.id.slice(2)] = t.value;
    return renderReqs();
  }
  if (t.id === "bul-dc") {
    for (const row of document.querySelectorAll("#bid-bulletins tbody tr")) row.hidden = t.checked && row.dataset.dc !== "1";
  }
}

async function onSubmit(e) {
  const f = e.target;
  if (f.id === "review-form") return saveReview(e);
  if (!["slcc-form", "delivery-form", "decision-form"].includes(f.id)) return;
  e.preventDefault();
  const d = formData(f);
  let body;
  if (f.id === "slcc-form") {
    const amount = Number(String(d.amount).replace(/[^\d.]/g, ""));
    body = { slcc: { name: d.name, amount: amount || null, completedOn: d.completedOn || null, completed: d.completed, similar: d.similar, by: ctx.me.email } };
  } else if (f.id === "delivery-form") {
    body = { delivery: { type: d.type || null, leadDays: Number(d.leadDays) || null, note: d.note, by: ctx.me.email } };
  } else body = { decision: d.decision, decision_note: d.decision_note };
  const btn = f.querySelector("button.primary");
  btn.disabled = true;
  try {
    await ctx.api("/api/bids/" + bid.id, { method: "PATCH", body });
    if (body.slcc) (bid.slcc = body.slcc), renderSlcc();
    if (body.delivery) (bid.delivery = body.delivery), renderDelivery();
    if (body.decision) Object.assign(bid, body, { decision_by: ctx.me.email, decision_at: Date.now() });
    renderSummary();
  } catch (err) {
    alert("Not saved: " + err.message);
    btn.disabled = false;
  }
}
document.addEventListener("submit", onSubmit);
