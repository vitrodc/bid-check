/* VITRO Bid Check: browser app. Bid checks (bids.js), library search, certificate
   register and folder sync.
   All data comes from this app's /api; identity comes from Cloudflare Access. */
import { extract, extractPages, TEXT_EXT, MAX_FILE } from "/lib/extract.js";
import { detectCertificate, classify } from "/lib/certs.js";
import { ocrWorthy } from "/lib/ocrpolicy.js";
import { initBids, showBids } from "/bids.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" }) : "Never");
const fmtDay = (iso) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { day: "numeric", month: "short", year: "numeric" }) : "");
const KIND_LABEL = { certificate: "Certificate", plan: "Plan or drawing", specification: "Specification", document: "Document" };
const STATUS_LABEL = { ok: "Text indexed", ocr: "Text read by OCR", scanned: "Scanned, name only", "name-only": "Name only", error: "Could not read" };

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
const daysTo = (iso) => Math.floor((new Date(iso + "T23:59:59") - new Date()) / 86400000);
function validity(expires) {
  if (!expires) return `<span class="st none">No expiry found</span>`;
  const days = daysTo(expires);
  if (days < 0) return `<span class="st bad">Expired</span>`;
  if (days <= 90) return `<span class="st warn">Expires in ${days} day${days === 1 ? "" : "s"}</span>`;
  return `<span class="st ok">Valid</span>`;
}
const stateOf = (g) => (g.primary.confirmed_at ? "confirmed" : g.primary.auto ? "auto" : "check");
function checked(g) {
  const r = g.primary;
  if (r.confirmed_at) {
    const changed = g.rows.some((x) => x.confirmed_at && x.modified > x.confirmed_at);
    return `${changed ? `<span class="st warn">File changed since confirmed</span><br>` : ""}<span class="st ok">Confirmed</span><br><span class="muted">${esc(fmtDay(new Date(r.confirmed_at).toISOString().slice(0, 10)))}<br>${esc(r.confirmed_by)}</span>`;
  }
  if (r.auto) return `<span class="st ok">Read automatically</span><br><span class="muted">All fields found. Bid checks use it until confirmed.</span>`;
  return `<span class="st warn">Needs checking</span>`;
}

let certRows = [];
let certGroups = [];
let certFilter = "";
let queue = null; // group keys waiting in the quick check

function groupCerts(rows) {
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.group)) by.set(r.group, []);
    by.get(r.group).push(r);
  }
  const fields = (r) => ["standard", "issuer", "cert_no", "issued", "expires"].filter((k) => r[k]).length;
  return [...by.entries()].map(([key, rs]) => {
    const primary = rs.find((r) => r.confirmed_at) || [...rs].sort((a, b) => fields(b) - fields(a) || b.modified - a.modified)[0];
    return { key, rows: rs, primary };
  });
}

async function loadCerts() {
  const tbody = $("#cert-table tbody");
  try {
    certRows = (await api("/api/certs")).results;
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="9">Could not load the register: ${esc(e.message)}</td></tr>`;
    return;
  }
  certGroups = groupCerts(certRows);
  const usable = certGroups.filter((g) => stateOf(g) !== "check");
  const count = (st) => certGroups.filter((g) => stateOf(g) === st).length;
  const soon = usable.filter((g) => g.primary.expires && daysTo(g.primary.expires) >= 0 && daysTo(g.primary.expires) <= 90).length;
  const expired = usable.filter((g) => g.primary.expires && daysTo(g.primary.expires) < 0).length;
  $("#cert-summary").innerHTML = [
    ["Certificates", certGroups.length, `${certRows.length} files, copies grouped`],
    ["Confirmed", count("confirmed")],
    ["Read automatically", count("auto")],
    ["Need checking", count("check")],
    ["Expire within 90 days", soon],
    ["Expired", expired],
  ].map(([l, v, sub]) => `<div class="kpi"><div class="label">${l}</div><div class="value">${v}</div>${sub ? `<div class="label">${sub}</div>` : ""}</div>`).join("");

  $("#cert-tools").innerHTML = `
    <label class="field">Show <select id="cert-filter">
      <option value="">All certificates</option><option value="check">Need checking</option><option value="auto">Read automatically</option><option value="confirmed">Confirmed</option>
    </select></label>
    ${me.editor && count("check") + count("auto") ? `<button class="primary" id="cert-queue">Check certificates (${count("check") + count("auto")} waiting)</button>` : ""}`;
  $("#cert-filter").value = certFilter;

  const shown = certGroups.filter((g) => !certFilter || stateOf(g) === certFilter);
  if (!certRows.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="muted">No certificate files found yet. Sync the presales folders under Sources.</td></tr>`;
  } else if (!shown.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="muted">None in this view.</td></tr>`;
  } else {
    tbody.innerHTML = shown
      .map((g) => {
        const r = g.primary;
        const copies = g.rows.filter((x) => x !== r);
        return `<tr>
        <td>${esc(r.standard || "")}${!r.standard ? '<span class="muted">Not detected</span>' : ""}</td>
        <td class="nowrap">${esc(r.rating || "")}</td>
        <td>${esc(r.issuer || "")}</td>
        <td>${esc(r.cert_no || "")}</td>
        <td class="nowrap">${esc(fmtDay(r.issued))}</td>
        <td class="nowrap">${esc(fmtDay(r.expires))}</td>
        <td>${validity(r.expires)}</td>
        <td>${checked(g)}${me.editor ? `<br><button class="link" data-edit="${esc(g.key)}">${r.confirmed_at ? "Edit" : "Check and confirm"}</button>` : ""}</td>
        <td class="file"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)}</a>${
          copies.length
            ? `<details><summary class="small">${copies.length} more cop${copies.length === 1 ? "y" : "ies"}</summary>${copies.map((c) => `<a class="small block" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.path)}</a>`).join("")}</details>`
            : ""
        }</td>
      </tr>`;
      })
      .join("");
  }
  const synced = sources.map((s) => s.syncedAt).filter(Boolean).sort().pop();
  $("#cert-source").textContent =
    `Source: certificate files in ${sources.map((s) => s.label).join(" and ")}` +
    (synced ? `, last synced ${fmtDate(synced)}.` : ".") +
    " Copies of one certificate (same number and dates) are grouped. \"Read automatically\" means every field was found unambiguously in the file's own text; an editor should still confirm it." +
    " Expiry counts include confirmed and automatically read certificates only.";
}

const CERT_FIELDS = ["standard", "rating", "issuer", "cert_no", "issued", "expires", "scope_note"];

function markText(text, r) {
  let h = esc(text);
  const terms = [r.cert_no, r.standard, r.issuer, r.rating].filter((t) => t && t.length >= 3);
  for (const t of terms) {
    const re = new RegExp(esc(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"), "gi");
    h = h.replace(re, (m) => `<mark>${m}</mark>`);
  }
  return h;
}

async function openCert(key) {
  const g = certGroups.find((x) => x.key === key);
  if (!g) return;
  const r = g.primary;
  const f = $("#cert-form");
  for (const k of CERT_FIELDS) f.elements[k].value = r[k] || "";
  $("#cert-file").innerHTML = `File: <a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.path)}</a>${
    g.rows.length > 1 ? `<br>Confirming also covers ${g.rows.length - 1} cop${g.rows.length === 2 ? "y" : "ies"} with the same number and dates.` : ""
  }`;
  const d = r.detected || {};
  const bits = [];
  if (r.text_status === "ocr") bits.push("Text read by OCR: check each field against the file");
  if (d.standards && d.standards.length > 1) bits.push("Standards mentioned: " + d.standards.join(", "));
  if (d.ambiguousDates && d.ambiguousDates.length) bits.push("Dates that could be read two ways: " + d.ambiguousDates.join(", "));
  $("#cert-detected").textContent = bits.join(". ");
  $("#cert-error").textContent = "";
  $("#cert-unconfirm").hidden = !r.confirmed_at;
  $("#cert-skip").hidden = !queue;
  $("#cert-progress").textContent = queue ? `${queue.done + 1} of ${queue.total}` : "";
  f.dataset.key = key;
  $("#cert-text").innerHTML = `<span class="muted">Loading the file's text...</span>`;
  if (!$("#cert-dialog").open) $("#cert-dialog").showModal();
  f.elements.standard.focus();
  try {
    const t = await api(`/api/docs/${r.doc_id}/text`);
    if (f.dataset.key !== key) return;
    $("#cert-text").innerHTML = t.text.trim() ? markText(t.text, r) : `<span class="muted">No text could be read from this file. Open it to check.</span>`;
  } catch (e) {
    $("#cert-text").textContent = "Could not load the text: " + e.message;
  }
}

function startQueue() {
  const order = { check: 0, auto: 1 };
  const keys = certGroups.filter((g) => stateOf(g) !== "confirmed").sort((a, b) => order[stateOf(a)] - order[stateOf(b)]).map((g) => g.key);
  if (!keys.length) return;
  queue = { keys, done: 0, total: keys.length };
  openCert(keys[0]);
}
function nextInQueue() {
  queue.done++;
  if (queue.done >= queue.keys.length) {
    queue = null;
    $("#cert-dialog").close();
    loadCerts();
    return;
  }
  openCert(queue.keys[queue.done]);
}

async function saveCert(ev) {
  const action = ev.submitter && ev.submitter.value;
  if (action === "cancel") {
    queue = null;
    loadCerts();
    return;
  }
  ev.preventDefault();
  if (action === "skip") return nextInQueue();
  const f = ev.target;
  const g = certGroups.find((x) => x.key === f.dataset.key);
  const body = Object.fromEntries(CERT_FIELDS.map((k) => [k, f.elements[k].value]));
  body.confirmed = action !== "unconfirm";
  body.also = g.rows.filter((x) => x !== g.primary).map((x) => x.doc_id);
  try {
    await api(`/api/certs/${g.primary.doc_id}`, { method: "PATCH", body });
    if (queue) return nextInQueue();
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
          <dt>Text read by OCR</dt><dd>${st.ocr || 0}</dd>
          <dt>Scanned, not yet read</dt><dd>${st.scanned || 0}</dd>
          <dt>Name only (drawings, images, large files)</dt><dd>${st["name-only"] || 0}</dd>
          <dt>Could not read</dt><dd>${st.error || 0}</dd>
          <dt>Certificates found</dt><dd>${(s.byKind || {}).certificate || 0}</dd>
        </dl>
        ${me.editor
          ? `<div class="row">
              <button class="primary" data-sync="${esc(s.id)}" ${(syncState[s.id] || {}).running ? "disabled" : ""}>${(syncState[s.id] || {}).running ? "Sync running..." : "Sync from my laptop"}</button>
              <label class="small"><input type="checkbox" data-ocr="${esc(s.id)}" checked> Read scanned certificates with OCR (first ${OCR_MAX_PAGES} pages, a few seconds a page). Scanned plans are listed by name.</label>
              <label class="small"><input type="checkbox" data-force="${esc(s.id)}"> Re-read every file</label>
            </div>
            <div class="bar" ${(syncState[s.id] || {}).running ? "" : "hidden"}><span></span></div>
            <div class="progress" aria-live="polite"></div>`
          : `<p class="small">Only editors can sync this folder.</p>`}
      </article>`;
    })
    .join("");
  for (const id of Object.keys(syncState)) paintSync(id);
}

const OCR_MAX_PAGES = 20;
const SKIP = /(^|\/)(\.|~\$|desktop\.ini$|thumbs\.db$|\.ds_store$)/i;

/* One unreadable folder or file (a OneDrive cloud-only file that will not download,
   a path too long for Windows, something moved mid-sync) is skipped and reported;
   it does not stop the sync, and its existing library entry is kept. */
async function walk(dir, prefix, out, bad) {
  try {
    for await (const [name, h] of dir.entries()) {
      const path = prefix ? prefix + "/" + name : name;
      if (SKIP.test(path)) continue;
      if (h.kind === "directory") await walk(h, path, out, bad);
      else out.push({ path, handle: h });
    }
  } catch (e) {
    bad.push({ path: prefix, folder: true, error: e.message });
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
    const bad = [];
    await walk(dir, "", list, bad);
    return { root: dir.name, files: list, bad };
  }
  return pickWithInput();
}

/* Sync progress lives here, not in the card: the Sources card is redrawn whenever the
   tab is opened, and the log and bar must survive that while a sync runs. */
const syncState = {};
function paintSync(sourceId) {
  const st = syncState[sourceId];
  const card = document.querySelector(`.card[data-source="${sourceId}"]`);
  if (!st || !card) return;
  const log = $(".progress", card);
  if (log) {
    log.textContent = st.log;
    log.scrollTop = log.scrollHeight;
  }
  const bar = $(".bar", card);
  if (bar) {
    bar.hidden = !st.running;
    $("span", bar).style.width = Math.round(st.frac * 100) + "%";
  }
  const btn = $("[data-sync]", card);
  if (btn) {
    btn.disabled = st.running;
    btn.textContent = st.running ? "Sync running..." : "Sync from my laptop";
  }
}

async function sync(sourceId, force, ocr) {
  if (syncState[sourceId] && syncState[sourceId].running) return;
  const src = sources.find((s) => s.id === sourceId);

  const picked = await pickFolder(sourceId);
  if (!picked) return;
  if (picked.root !== src.folder && !confirm(`You picked "${picked.root}", but this source is "${src.folder}". Sync it anyway?`)) return;

  const st = (syncState[sourceId] = { running: true, log: "", frac: 0 });
  const say = (s) => {
    st.log += s + "\n";
    paintSync(sourceId);
  };
  const setBar = (f) => {
    st.frac = f;
    paintSync(sourceId);
  };
  paintSync(sourceId);
  window.onbeforeunload = () => "Sync in progress";
  // While a Web Lock is held, Chrome and Edge do not freeze or discard the browser tab
  // when it is in the background, so the sync keeps going in another browser tab.
  let releaseLock = () => {};
  if (navigator.locks) {
    await new Promise((held) =>
      navigator.locks.request("bidcheck-sync-" + sourceId, () => new Promise((release) => { releaseLock = release; held(); })),
    ).catch(() => {});
  }
  try {
    say(`Reading file list from "${picked.root}"...`);
    const entries = [];
    const bad = [...(picked.bad || [])];
    for (const f of picked.files) {
      try {
        entries.push({ path: f.path, file: f.file || (await f.handle.getFile()) });
      } catch (e) {
        bad.push({ path: f.path, error: e.message });
      }
    }
    for (const b of bad) say(`  Skipped ${b.folder ? "folder" : "file"} "${b.path || picked.root}": ${b.error}`);
    if (bad.length)
      say(`  ${bad.length} item${bad.length === 1 ? "" : "s"} could not be opened. In File Explorer, right-click and choose "Always keep on this device", check the path is not too long, then sync again.`);
    const manifest = await api(`/api/sources/${sourceId}/manifest`, {
      method: "POST",
      body: {
        force,
        ocr,
        files: entries.map((e) => ({ path: e.path, size: e.file.size, modified: e.file.lastModified })),
        keep: bad.filter((b) => !b.folder).map((b) => b.path).slice(0, 2000),
        keepFolders: bad.filter((b) => b.folder).map((b) => b.path).slice(0, 200),
      },
    });
    say(`${manifest.total} files found. ${manifest.need.length} new or changed. ${manifest.removed} removed from the library.`);
    const need = new Set(manifest.need);
    const todo = entries.filter((e) => need.has(e.path));

    let batch = [], batchChars = 0, done = 0, failed = 0, scanned = 0, ocrDone = 0, skippedOcr = 0;
    const flush = async () => {
      if (!batch.length) return;
      await api(`/api/sources/${sourceId}/docs`, { method: "POST", body: { docs: batch } });
      batch = [];
      batchChars = 0;
    };
    for (const e of todo) {
      const ext = (e.path.split(".").pop() || "").toLowerCase();
      const readable = TEXT_EXT.includes(ext) && e.file.size <= MAX_FILE;
      if (readable) say(`[${done + 1} of ${todo.length}] Reading ${e.path}`);
      let r = await extract(e.file);
      if (r.status === "scanned" && ocr && !ocrWorthy(e.path)) {
        say(`  Scanned plan or document: listed by name, not read with OCR`);
        skippedOcr++;
      } else if (r.status === "scanned" && ocr) {
        say(`  Scanned: reading with OCR`);
        let timer;
        const p = await Promise.race([
          extractPages(e.file, { ocr: true, maxPages: OCR_MAX_PAGES, budgetMs: 5 * 60_000 }),
          new Promise((ok) => (timer = setTimeout(() => ok({ pages: [], error: "OCR stopped after 7 minutes" }), 7 * 60_000))),
        ]).finally(() => clearTimeout(timer));
        const text = p.pages.map((x) => x.text).join("\n\f\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n");
        if (p.ocrPages && text.replace(/\s+/g, "").length > 40) {
          r = { text, pages: p.total || r.pages, status: "ocr" };
          ocrDone++;
        } else if (p.error) say(`  ${p.error}`);
      }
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
        ...("siteSpecs" in r ? { siteSpecs: r.siteSpecs } : {}),
      });
      if (r.siteSpecs) say(`  Site specifications: ${r.siteSpecs.sites.length} sites, ${r.siteSpecs.rows.length} rows (${r.siteSpecs.dropped} capacity or customer rows left out)`);
      batchChars += r.text.length;
      done++;
      setBar(done / Math.max(1, todo.length));
      if (batch.length >= 20 || batchChars > 1_500_000) await flush();
    }
    await flush();
    await api(`/api/sources/${sourceId}/complete`, {
      method: "POST",
      body: { rootName: picked.root, updated: done, removed: manifest.removed, failed: failed + bad.length },
    });
    say(`Done. ${done} files processed: ${ocrDone} read by OCR, ${scanned} scanned and listed by name only${skippedOcr ? ` (${skippedOcr} of them plans or other documents, not read with OCR)` : ""}, ${failed} could not be read.`);
  } catch (e) {
    say("Sync stopped: " + e.message + ". Run it again to continue; finished files are kept.");
  } finally {
    window.onbeforeunload = Object.values(syncState).some((x) => x.running && x !== st) ? window.onbeforeunload : null;
    st.running = false;
    releaseLock();
    await loadSources();
    paintSync(sourceId);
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
  document.addEventListener("change", (e) => {
    if (e.target.id === "cert-filter") {
      certFilter = e.target.value;
      loadCerts();
    }
  });
  // Enter confirms in the quick check (the first button in the form is Cancel)
  $("#cert-form").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName === "INPUT") {
      e.preventDefault();
      $("#cert-form").requestSubmit($("#cert-confirm"));
    }
  });
  $("#cert-dialog").addEventListener("close", () => {
    if (queue) {
      queue = null;
      loadCerts();
    }
  });
  document.addEventListener("click", (e) => {
    if (e.target.id === "cert-queue") return startQueue();
    const t = e.target.closest("[data-sync],[data-edit]");
    if (!t) return;
    if (t.dataset.sync)
      sync(t.dataset.sync, !!(document.querySelector(`[data-force="${t.dataset.sync}"]`) || {}).checked, !!(document.querySelector(`[data-ocr="${t.dataset.sync}"]`) || {}).checked);
    if (t.dataset.edit) openCert(t.dataset.edit);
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
