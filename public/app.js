/* VITRO Bid Check: browser app. Bid checks (bids.js), library search, certificate
   register and folder sync.
   All data comes from this app's /api; identity comes from Cloudflare Access. */
import { extract, TEXT_EXT, MAX_FILE } from "/lib/extract.js";
import { detectCertificate, classify } from "/lib/certs.js";
import { initBids, showBids } from "/bids.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" }) : "Never");
const fmtDay = (iso) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { day: "numeric", month: "short", year: "numeric" }) : "");
const KIND_LABEL = { certificate: "Certificate", plan: "Plan or drawing", specification: "Specification", document: "Document" };
const STATUS_LABEL = { ok: "Text indexed", scanned: "Scanned, name only", "name-only": "Name only", error: "Could not read" };

let me = { email: "", editor: false };
let sources = [];

async function api(path, opts = {}) {
  const r = await fetch(path, {
    ...opts,
    headers: opts.body ? { "content-type": "application/json" } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

/* ---------- tabs ---------- */
function showTab(id) {
  for (const b of document.querySelectorAll(".tabs button")) {
    const on = b.getAttribute("aria-controls") === id;
    b.setAttribute("aria-selected", on);
    document.getElementById(b.getAttribute("aria-controls")).hidden = !on;
  }
  try { localStorage.setItem("bidcheck.tab", id); } catch {}
  if (id === "bids") showBids();
  if (id === "certs") loadCerts();
  if (id === "sources") loadSources();
}

/* ---------- library ---------- */
let searchSeq = 0;
async function runSearch() {
  const q = $("#q").value.trim();
  const params = new URLSearchParams({ q, source: $("#f-source").value, kind: $("#f-kind").value });
  const seq = ++searchSeq;
  let res;
  try {
    res = await api("/api/search?" + params);
  } catch (e) {
    $("#result-meta").textContent = "Search failed: " + e.message;
    return;
  }
  if (seq !== searchSeq) return;
  const list = $("#results");
  const total = sources.reduce((n, s) => n + s.fileCount, 0);
  if (!total) {
    list.innerHTML = "";
    $("#result-meta").innerHTML = `<span class="empty block">The library is empty. An editor needs to sync the presales folders under Sources first.</span>`;
    return;
  }
  $("#result-meta").textContent = q
    ? `${res.results.length}${res.results.length === 60 ? "+" : ""} files match "${q}".`
    : `Showing ${res.results.length} of ${total} files. Type to search names and contents.`;
  list.innerHTML = res.results
    .map((r) => {
      const src = sources.find((s) => s.id === r.source);
      const snip = r.snippet ? `<p class="snip">${esc(r.snippet).replace(/\u0002/g, "<mark>").replace(/\u0003/g, "</mark>")}</p>` : "";
      return `<li>
        <a class="name" href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)}</a>
        <div class="path">${esc(src ? src.label : r.source)} / ${esc(r.path)}</div>
        <div class="tags"><span class="tag">${esc(KIND_LABEL[r.kind] || r.kind)}</span>${r.text_status !== "ok" ? `<span class="tag">${esc(STATUS_LABEL[r.text_status])}</span>` : ""}${r.pages ? `<span class="tag">${r.pages} pages</span>` : ""}</div>
        ${snip}
      </li>`;
    })
    .join("");
}
let searchTimer;
const queueSearch = () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 200); };

/* ---------- certificates ---------- */
function validity(expires) {
  if (!expires) return `<span class="st none">No expiry found</span>`;
  const days = Math.floor((new Date(expires + "T23:59:59") - new Date()) / 86400000);
  if (days < 0) return `<span class="st bad">Expired</span>`;
  if (days <= 90) return `<span class="st warn">Expires in ${days} day${days === 1 ? "" : "s"}</span>`;
  return `<span class="st ok">Valid</span>`;
}
function checked(r) {
  if (!r.confirmed_at) return `<span class="st none">Detected, unconfirmed</span>`;
  const changed = r.modified > r.confirmed_at;
  return `${changed ? `<span class="st warn">File changed since confirmed</span><br>` : ""}<span class="muted">Confirmed ${esc(fmtDay(new Date(r.confirmed_at).toISOString().slice(0, 10)))}<br>${esc(r.confirmed_by)}</span>`;
}

let certRows = [];
async function loadCerts() {
  const tbody = $("#cert-table tbody");
  try {
    certRows = (await api("/api/certs")).results;
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="9">Could not load the register: ${esc(e.message)}</td></tr>`;
    return;
  }
  const today = new Date();
  const confirmed = certRows.filter((r) => r.confirmed_at).length;
  const expired = certRows.filter((r) => r.expires && new Date(r.expires + "T23:59:59") < today).length;
  const soon = certRows.filter((r) => {
    if (!r.expires) return false;
    const d = (new Date(r.expires + "T23:59:59") - today) / 86400000;
    return d >= 0 && d <= 90;
  }).length;
  $("#cert-summary").innerHTML = [
    ["Certificate files", certRows.length],
    ["Confirmed", confirmed],
    ["Expire within 90 days", soon],
    ["Expired", expired],
  ].map(([l, v]) => `<div class="kpi"><div class="label">${l}</div><div class="value">${v}</div></div>`).join("");

  if (!certRows.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="muted">No certificate files found yet. Sync the presales folders under Sources.</td></tr>`;
  } else {
    tbody.innerHTML = certRows
      .map((r) => `<tr>
        <td>${esc(r.standard || "")}${!r.standard ? '<span class="muted">Not detected</span>' : ""}</td>
        <td class="nowrap">${esc(r.rating || "")}</td>
        <td>${esc(r.issuer || "")}</td>
        <td>${esc(r.cert_no || "")}</td>
        <td class="nowrap">${esc(fmtDay(r.issued))}</td>
        <td class="nowrap">${esc(fmtDay(r.expires))}</td>
        <td>${validity(r.expires)}</td>
        <td>${checked(r)}${me.editor ? `<br><button class="link" data-edit="${r.doc_id}">${r.confirmed_at ? "Edit" : "Check and confirm"}</button>` : ""}</td>
        <td class="file"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)}</a></td>
      </tr>`)
      .join("");
  }
  const synced = sources.map((s) => s.syncedAt).filter(Boolean).sort().pop();
  $("#cert-source").textContent =
    `Source: certificate files in ${sources.map((s) => s.label).join(" and ")}` +
    (synced ? `, last synced ${fmtDate(synced)}.` : ".") +
    " Unconfirmed rows were read automatically and must be checked against the certificate before use in a bid.";
}

function openCert(id) {
  const r = certRows.find((x) => x.doc_id === id);
  if (!r) return;
  const f = $("#cert-form");
  for (const k of ["standard", "rating", "issuer", "cert_no", "issued", "expires", "scope_note"]) f.elements[k].value = r[k] || "";
  $("#cert-file").innerHTML = `File: <a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.path)}</a>`;
  const d = r.detected || {};
  const bits = [];
  if (d.standards && d.standards.length > 1) bits.push("Standards mentioned: " + d.standards.join(", "));
  if (d.ambiguousDates && d.ambiguousDates.length) bits.push("Dates that could be read two ways: " + d.ambiguousDates.join(", "));
  $("#cert-detected").textContent = bits.join(". ");
  $("#cert-error").textContent = "";
  $("#cert-unconfirm").hidden = !r.confirmed_at;
  f.dataset.id = id;
  $("#cert-dialog").showModal();
}

async function saveCert(ev) {
  const action = ev.submitter && ev.submitter.value;
  if (action === "cancel") return;
  ev.preventDefault();
  const f = ev.target;
  const body = Object.fromEntries(["standard", "rating", "issuer", "cert_no", "issued", "expires", "scope_note"].map((k) => [k, f.elements[k].value]));
  body.confirmed = action !== "unconfirm";
  try {
    await api(`/api/certs/${f.dataset.id}`, { method: "PATCH", body });
    $("#cert-dialog").close();
    loadCerts();
  } catch (e) {
    $("#cert-error").textContent = e.message;
  }
}

/* ---------- sources and sync ---------- */
async function loadSources() {
  try {
    sources = (await api("/api/sources")).sources;
  } catch (e) {
    $("#source-cards").textContent = "Could not load sources: " + e.message;
    return;
  }
  const sel = $("#f-source");
  if (sel.options.length === 1) for (const s of sources) sel.add(new Option(s.label, s.id));
  $("#source-cards").innerHTML = sources
    .map((s) => {
      const st = s.byStatus || {};
      return `<article class="card" data-source="${esc(s.id)}">
        <div>
          <p class="eyebrow">OneDrive folder</p>
          <h2>${esc(s.label)}</h2>
          <p class="small">${esc(s.owner)} · <a href="${esc(s.web)}" target="_blank" rel="noopener">Open in OneDrive</a></p>
        </div>
        <dl class="stats">
          <dt>Last synced</dt><dd>${esc(fmtDate(s.syncedAt))}</dd>
          <dt>Synced by</dt><dd>${esc(s.syncedBy || "")}</dd>
          <dt>Files</dt><dd>${s.fileCount}</dd>
          <dt>Text indexed</dt><dd>${st.ok || 0}</dd>
          <dt>Scanned, need OCR</dt><dd>${st.scanned || 0}</dd>
          <dt>Name only (drawings, images, large files)</dt><dd>${st["name-only"] || 0}</dd>
          <dt>Could not read</dt><dd>${st.error || 0}</dd>
          <dt>Certificates found</dt><dd>${(s.byKind || {}).certificate || 0}</dd>
        </dl>
        ${me.editor
          ? `<div class="row">
              <button class="primary" data-sync="${esc(s.id)}">Sync from my laptop</button>
              <label class="small"><input type="checkbox" data-force="${esc(s.id)}"> Re-read every file</label>
            </div>
            <div class="bar" hidden><span></span></div>
            <div class="progress" aria-live="polite"></div>`
          : `<p class="small">Only editors can sync this folder.</p>`}
      </article>`;
    })
    .join("");
}

const SKIP = /(^|\/)(\.|~\$|desktop\.ini$|thumbs\.db$|\.ds_store$)/i;

async function walk(dir, prefix, out) {
  for await (const [name, h] of dir.entries()) {
    const path = prefix ? prefix + "/" + name : name;
    if (SKIP.test(path)) continue;
    if (h.kind === "directory") await walk(h, path, out);
    else out.push({ path, handle: h });
  }
}

function pickWithInput() {
  return new Promise((resolve) => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.webkitdirectory = true;
    inp.multiple = true;
    inp.addEventListener("change", () => {
      const files = [...inp.files];
      if (!files.length) return resolve(null);
      const root = files[0].webkitRelativePath.split("/")[0];
      resolve({
        root,
        files: files
          .map((f) => ({ path: f.webkitRelativePath.split("/").slice(1).join("/"), file: f }))
          .filter((f) => f.path && !SKIP.test(f.path)),
      });
    });
    inp.addEventListener("cancel", () => resolve(null));
    inp.click();
  });
}

async function pickFolder(sourceId) {
  if (window.showDirectoryPicker) {
    let dir;
    try {
      dir = await window.showDirectoryPicker({ id: "bidcheck-" + sourceId, mode: "read" });
    } catch (e) {
      if (e.name === "AbortError") return null;
      throw e;
    }
    const list = [];
    await walk(dir, "", list);
    return { root: dir.name, files: list };
  }
  return pickWithInput();
}

async function sync(sourceId, force) {
  const card = document.querySelector(`.card[data-source="${sourceId}"]`);
  const log = $(".progress", card);
  const bar = $(".bar", card);
  const btn = $("[data-sync]", card);
  const say = (s) => { log.textContent += s + "\n"; log.scrollTop = log.scrollHeight; };
  const src = sources.find((s) => s.id === sourceId);

  const picked = await pickFolder(sourceId);
  if (!picked) return;
  if (picked.root !== src.folder && !confirm(`You picked "${picked.root}", but this source is "${src.folder}". Sync it anyway?`)) return;

  btn.disabled = true;
  log.textContent = "";
  bar.hidden = false;
  const setBar = (f) => ($("span", bar).style.width = Math.round(f * 100) + "%");
  setBar(0);
  window.onbeforeunload = () => "Sync in progress";
  try {
    say(`Reading file list from "${picked.root}"...`);
    const entries = [];
    for (const f of picked.files) {
      const file = f.file || (await f.handle.getFile());
      entries.push({ path: f.path, file });
    }
    const manifest = await api(`/api/sources/${sourceId}/manifest`, {
      method: "POST",
      body: { force, files: entries.map((e) => ({ path: e.path, size: e.file.size, modified: e.file.lastModified })) },
    });
    say(`${manifest.total} files found. ${manifest.need.length} new or changed. ${manifest.removed} removed from the library.`);
    const need = new Set(manifest.need);
    const todo = entries.filter((e) => need.has(e.path));

    let batch = [], batchChars = 0, done = 0, failed = 0, scanned = 0;
    const flush = async () => {
      if (!batch.length) return;
      await api(`/api/sources/${sourceId}/docs`, { method: "POST", body: { docs: batch } });
      batch = [];
      batchChars = 0;
    };
    for (const e of todo) {
      const ext = (e.path.split(".").pop() || "").toLowerCase();
      const readable = TEXT_EXT.includes(ext) && e.file.size <= MAX_FILE;
      if (readable) say(`Reading ${e.path}`);
      const r = await extract(e.file);
      if (r.status === "error") { failed++; say(`  Could not read: ${r.error}`); }
      if (r.status === "scanned") scanned++;
      const cert = detectCertificate(r.text, e.path);
      const kind = classify(e.path, r.text, cert);
      batch.push({
        path: e.path,
        size: e.file.size,
        modified: e.file.lastModified,
        kind,
        textStatus: r.status,
        pages: r.pages,
        body: r.text,
        cert: kind === "certificate" ? cert : null,
      });
      batchChars += r.text.length;
      done++;
      setBar(done / Math.max(1, todo.length));
      if (batch.length >= 20 || batchChars > 1_500_000) await flush();
    }
    await flush();
    await api(`/api/sources/${sourceId}/complete`, {
      method: "POST",
      body: { rootName: picked.root, updated: done, removed: manifest.removed, failed },
    });
    say(`Done. ${done} files processed: ${scanned} scanned (searchable by name until OCR), ${failed} could not be read.`);
  } catch (e) {
    say("Sync stopped: " + e.message + ". Run it again to continue; finished files are kept.");
  } finally {
    window.onbeforeunload = null;
    btn.disabled = false;
    const keep = log.textContent;
    await loadSources();
    const again = document.querySelector(`.card[data-source="${sourceId}"] .progress`);
    if (again) again.textContent = keep;
  }
}

/* ---------- start ---------- */
async function start() {
  try {
    me = await api("/api/me");
  } catch (e) {
    $("main").innerHTML = `<div class="empty">Could not load Bid Check: ${esc(e.message)}</div>`;
    return;
  }
  $("#who").innerHTML = `${esc(me.email)} <span class="tag ${me.editor ? "on" : ""}">${me.editor ? "Editor" : "Reader"}</span>`;
  $("#build").textContent = me.build || "";

  for (const b of document.querySelectorAll(".tabs button")) b.addEventListener("click", () => showTab(b.getAttribute("aria-controls")));
  $("#search-form").addEventListener("submit", (e) => { e.preventDefault(); runSearch(); });
  $("#q").addEventListener("input", queueSearch);
  $("#f-source").addEventListener("change", runSearch);
  $("#f-kind").addEventListener("change", runSearch);
  $("#cert-form").addEventListener("submit", saveCert);
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-sync],[data-edit]");
    if (!t) return;
    if (t.dataset.sync) sync(t.dataset.sync, !!(document.querySelector(`[data-force="${t.dataset.sync}"]`) || {}).checked);
    if (t.dataset.edit) openCert(Number(t.dataset.edit));
  });

  initBids({ api, me, sources: () => sources });
  await loadSources();
  let tab = "bids";
  try { tab = localStorage.getItem("bidcheck.tab") || tab; } catch {}
  if (location.hash.startsWith("#bid")) tab = "bids";
  showTab(["bids", "library", "certs", "sources"].includes(tab) ? tab : "bids");
  runSearch();
}
start();
