/* VITRO Bid Check Worker.

   Phase 0 and 1: an evidence library for presales bid qualification.
   - Every request passes the Cloudflare Access check in access.js first, static files
     included (wrangler.jsonc sets run_worker_first).
   - An editor syncs the two presales OneDrive folders from their own laptop: the page
     reads the locally synced folder, extracts text in the browser and posts it here
     (/api/sources/:id/manifest, /docs, /complete). File contents never leave the
     laptop except as extracted text; the files themselves stay in OneDrive and the
     app links back to them.
   - Everyone with Access can search the library (/api/search) and read the
     certificate register (/api/certs). Editors confirm certificate details.

   Phase 2: bid checks. The browser reads a TOR package (with OCR for scanned pages),
   runs the rule-based analysis in public/lib/analyze.js and saves the result here
   (/api/bids). Anyone signed in can review items and record the decision; the
   creator or an editor can delete a bid. Every change is in the audit log. */

import { verifyAccess, devIdentity } from "./access.js";
import { SOURCES, fileUrl } from "./sources.js";
import { ftsQuery, ftsAny } from "./search.js";
import { restrictedRow } from "../public/lib/specsheet.js";
import { ocrWorthy } from "../public/lib/ocrpolicy.js";
import { restrictedFile } from "../public/lib/evidencepolicy.js";

const KINDS = ["certificate", "plan", "specification", "document"];
const TEXT_STATUS = ["ok", "ocr", "scanned", "name-only", "error"];
const MAX_BODY = 400_000; // characters of extracted text kept per file
const MAX_MANIFEST = 20_000;
const MAX_DOCS_PER_CALL = 25;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SPECS = 600_000; // characters of one stored site specifications grid
const SPEC_EXT = ["xlsx"];

const SECURITY = {
  "content-security-policy":
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self'; img-src 'self' data:; " +
    "connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

function withSecurity(res) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY)) if (!r.headers.has(k)) r.headers.set(k, v);
  return r;
}

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function page(status, title, body) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;padding:48px 16px;background:#F5F6F8;color:#1A1A2E;font:15px/22px Aptos,"Segoe UI",system-ui,sans-serif}main{max-width:560px;margin:auto;background:#fff;border:1px solid #D1D1D1;border-radius:8px;padding:24px}p.e{margin:0 0 8px;color:#00006E;font-weight:700;font-size:11px;letter-spacing:.12em;text-transform:uppercase}h1{margin:0 0 8px;font:600 24px/32px "Aptos Display",Aptos,"Segoe UI",sans-serif}</style>
</head><body><main><p class="e">Bid Check</p><h1>${title}</h1><p>${body}</p></main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
}

const editorsOf = (env) =>
  String(env.EDITORS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

function buildStamp(env) {
  const v = env.CF_VERSION_METADATA;
  if (!v || !(v.id || v.timestamp)) return null;
  const t = v.timestamp ? new Date(v.timestamp) : null;
  const when = t && !isNaN(t) ? t.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "";
  return ["Build", when, String(v.id || "").slice(0, 8)].filter(Boolean).join(" ");
}

async function audit(env, email, action, detail) {
  await env.DB.prepare("INSERT INTO audit (at, email, action, detail) VALUES (?, ?, ?, ?)")
    .bind(Date.now(), email, action, detail ? JSON.stringify(detail).slice(0, 4000) : null)
    .run();
}

async function readJson(req, max = 8_000_000) {
  const ct = req.headers.get("content-type") || "";
  if (!ct.startsWith("application/json")) throw new HttpError(415, "send application/json");
  const text = await req.text();
  if (text.length > max) throw new HttpError(413, "request too large");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "bad json");
  }
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const int = (v) => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);

function cleanPath(p) {
  const s = str(p, 1024).replace(/\\/g, "/").replace(/^\/+/, "");
  if (!s || s.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) return "";
  return s;
}

function cleanCert(c) {
  if (!c || typeof c !== "object") return null;
  const date = (v) => (typeof v === "string" && DATE_RE.test(v) ? v : null);
  return {
    standard: str(c.standard, 120) || null,
    rating: str(c.rating, 80) || null,
    issuer: str(c.issuer, 120) || null,
    cert_no: str(c.certNo, 80) || null,
    issued: date(c.issued),
    expires: date(c.expires),
    detected: JSON.stringify({
      standards: Array.isArray(c.standards) ? c.standards.slice(0, 10).map((s) => str(s, 80)) : [],
      rating: str(c.rating, 80) || null,
      issuer: str(c.issuer, 120) || null,
      certNo: str(c.certNo, 80) || null,
      issued: date(c.issued),
      expires: date(c.expires),
      ambiguousDates: Array.isArray(c.ambiguousDates) ? c.ambiguousDates.slice(0, 10).map((s) => str(s, 40)) : [],
    }),
  };
}

/* ---------- API handlers ---------- */

async function sourcesSummary(env) {
  const rows = (await env.DB.prepare("SELECT * FROM sources").all()).results;
  const counts = (
    await env.DB.prepare("SELECT source, text_status, kind, COUNT(*) AS n FROM docs GROUP BY source, text_status, kind").all()
  ).results;
  return Object.values(SOURCES).map((s) => {
    const row = rows.find((r) => r.id === s.id) || {};
    const mine = counts.filter((c) => c.source === s.id);
    const by = (key) => mine.reduce((o, c) => ((o[c[key]] = (o[c[key]] || 0) + c.n), o), {});
    return {
      id: s.id,
      label: s.label,
      folder: s.folder,
      owner: s.owner,
      web: s.web,
      syncedAt: row.synced_at || null,
      syncedBy: row.synced_by || null,
      rootName: row.root_name || null,
      fileCount: row.file_count || 0,
      byStatus: by("text_status"),
      byKind: by("kind"),
    };
  });
}

/* A workbook read before site specifications were stored as a grid is read again once. */
const needsGrid = (k) => SPEC_EXT.includes(k.ext) && k.text_status === "ok" && !k.specs;

/* Checks a site specifications grid from the browser and returns it as JSON text, or
   null for "checked, not a specifications table". Capacity and customer-base rows are
   dropped here as well as in the browser. */
function cleanSpecs(v) {
  if (!v || typeof v !== "object" || !Array.isArray(v.sites) || !Array.isArray(v.rows)) return null;
  const sites = [...new Set(v.sites.map((x) => str(x, 120).trim()).filter(Boolean))].slice(0, 40);
  if (!sites.length) return null;
  const rows = [];
  for (const r of v.rows.slice(0, 1500)) {
    if (!r || typeof r !== "object" || !Array.isArray(r.label)) continue;
    const label = r.label.map((x) => str(x, 300)).filter(Boolean).slice(0, 6);
    if (!label.length || restrictedRow(label)) continue;
    const values = {};
    for (const site of sites) {
      const x = r.values && r.values[site];
      if (typeof x === "string" && x.trim()) values[site] = str(x, 1000);
    }
    if (!Object.keys(values).length) continue;
    rows.push({ label, benchmark: str(r.benchmark, 300), example: str(r.example, 200), values });
  }
  const out = { sheet: str(v.sheet, 120), sites, rows };
  let t = JSON.stringify(out);
  while (t.length > MAX_SPECS && out.rows.length) {
    out.rows.length = Math.floor(out.rows.length * 0.9);
    t = JSON.stringify(out);
  }
  return t;
}

async function manifest(env, me, sourceId, req) {
  const b = await readJson(req);
  if (!Array.isArray(b.files) || b.files.length > MAX_MANIFEST) throw new HttpError(400, "files must be a list of at most " + MAX_MANIFEST);
  const incoming = new Map();
  for (const f of b.files) {
    const path = cleanPath(f && f.path);
    if (path) incoming.set(path, { size: int(f.size), modified: int(f.modified) });
  }
  const existing = (
    await env.DB.prepare("SELECT id, path, ext, size, modified, text_status, EXISTS (SELECT 1 FROM site_specs s WHERE s.doc_id = docs.id) AS specs FROM docs WHERE source = ?").bind(sourceId).all()
  ).results;
  const known = new Map(existing.map((r) => [r.path, r]));

  const need = [];
  for (const [path, f] of incoming) {
    const k = known.get(path);
    if (b.force || !k || k.size !== f.size || k.modified !== f.modified || k.text_status === "error" || (b.ocr && k.text_status === "scanned" && ocrWorthy(path)) || needsGrid(k)) need.push(path);
  }
  // files and folders the browser could not open this time keep their entries
  const keep = new Set((Array.isArray(b.keep) ? b.keep : []).map(cleanPath).filter(Boolean));
  const keepFolders = (Array.isArray(b.keepFolders) ? b.keepFolders : []).map((p) => (p === "" ? "" : cleanPath(p))).filter((p) => p !== null && p !== undefined);
  const kept = (path) => keep.has(path) || keepFolders.some((f) => f === "" || path.startsWith(f + "/"));
  const gone = existing.filter((r) => !incoming.has(r.path) && !kept(r.path));
  for (let i = 0; i < gone.length; i += 30) {
    const chunk = gone.slice(i, i + 30);
    const stmts = [];
    for (const r of chunk) {
      stmts.push(env.DB.prepare("DELETE FROM certs WHERE doc_id = ?").bind(r.id));
      stmts.push(env.DB.prepare("DELETE FROM site_specs WHERE doc_id = ?").bind(r.id));
      stmts.push(env.DB.prepare("DELETE FROM docs_fts WHERE rowid = ?").bind(r.id));
      stmts.push(env.DB.prepare("DELETE FROM docs WHERE id = ?").bind(r.id));
    }
    await env.DB.batch(stmts);
  }
  return json({ need, removed: gone.length, total: incoming.size });
}

async function ingest(env, me, sourceId, req) {
  const b = await readJson(req);
  if (!Array.isArray(b.docs) || b.docs.length > MAX_DOCS_PER_CALL) throw new HttpError(400, "docs must be a list of at most " + MAX_DOCS_PER_CALL);
  const now = Date.now();
  const stmts = [];
  let n = 0;
  for (const d of b.docs) {
    const path = cleanPath(d && d.path);
    if (!path) continue;
    const name = path.split("/").pop();
    const ext = (name.includes(".") ? name.split(".").pop() : "").toLowerCase().slice(0, 12);
    const kind = KINDS.includes(d.kind) ? d.kind : "document";
    const status = TEXT_STATUS.includes(d.textStatus) ? d.textStatus : "name-only";
    const body = str(d.body, MAX_BODY);
    const pages = Number.isFinite(d.pages) ? int(d.pages) : null;
    const key = [sourceId, path];
    stmts.push(
      env.DB.prepare(
        `INSERT INTO docs (source, path, name, ext, size, modified, kind, text_status, pages, chars, indexed_at, indexed_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (source, path) DO UPDATE SET name = excluded.name, ext = excluded.ext, size = excluded.size,
           modified = excluded.modified, kind = excluded.kind, text_status = excluded.text_status, pages = excluded.pages,
           chars = excluded.chars, indexed_at = excluded.indexed_at, indexed_by = excluded.indexed_by`,
      ).bind(sourceId, path, name, ext, int(d.size), int(d.modified), kind, status, pages, body.length, now, me),
      env.DB.prepare("DELETE FROM docs_fts WHERE rowid = (SELECT id FROM docs WHERE source = ? AND path = ?)").bind(...key),
      env.DB.prepare("INSERT INTO docs_fts (rowid, name, path, body) SELECT id, ?, ?, ? FROM docs WHERE source = ? AND path = ?").bind(
        name,
        path.replace(/[/_.-]+/g, " "),
        body,
        ...key,
      ),
    );
    const c = kind === "certificate" ? cleanCert(d.cert) : null;
    if (c) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO certs (doc_id, standard, rating, issuer, cert_no, issued, expires, detected)
           SELECT id, ?, ?, ?, ?, ?, ?, ? FROM docs WHERE source = ? AND path = ?
           ON CONFLICT (doc_id) DO UPDATE SET detected = excluded.detected,
             standard = CASE WHEN certs.confirmed_at IS NULL THEN excluded.standard ELSE certs.standard END,
             rating   = CASE WHEN certs.confirmed_at IS NULL THEN excluded.rating   ELSE certs.rating   END,
             issuer   = CASE WHEN certs.confirmed_at IS NULL THEN excluded.issuer   ELSE certs.issuer   END,
             cert_no  = CASE WHEN certs.confirmed_at IS NULL THEN excluded.cert_no  ELSE certs.cert_no  END,
             issued   = CASE WHEN certs.confirmed_at IS NULL THEN excluded.issued   ELSE certs.issued   END,
             expires  = CASE WHEN certs.confirmed_at IS NULL THEN excluded.expires  ELSE certs.expires  END`,
        ).bind(c.standard, c.rating, c.issuer, c.cert_no, c.issued, c.expires, c.detected, ...key),
      );
    } else {
      stmts.push(
        env.DB.prepare(
          "DELETE FROM certs WHERE confirmed_at IS NULL AND doc_id = (SELECT id FROM docs WHERE source = ? AND path = ?)",
        ).bind(...key),
      );
    }
    if ("siteSpecs" in d) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO site_specs (doc_id, data, read_at) SELECT id, ?, ? FROM docs WHERE source = ? AND path = ?
           ON CONFLICT (doc_id) DO UPDATE SET data = excluded.data, read_at = excluded.read_at`,
        ).bind(cleanSpecs(d.siteSpecs), now, ...key),
      );
    }
    n++;
  }
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true, stored: n });
}

async function complete(env, me, sourceId, req) {
  const b = await readJson(req);
  const total = (await env.DB.prepare("SELECT COUNT(*) AS n FROM docs WHERE source = ?").bind(sourceId).first()).n;
  await env.DB.prepare(
    `INSERT INTO sources (id, root_name, synced_at, synced_by, file_count) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET root_name = excluded.root_name, synced_at = excluded.synced_at,
       synced_by = excluded.synced_by, file_count = excluded.file_count`,
  )
    .bind(sourceId, str(b.rootName, 200), Date.now(), me, total)
    .run();
  await audit(env, me, "sync", { source: sourceId, total, updated: int(b.updated), removed: int(b.removed), failed: int(b.failed) });
  return json({ ok: true, total });
}

function withLinks(rows) {
  return rows.map((r) => ({ ...r, url: fileUrl(r.source, r.path) }));
}

async function search(env, url) {
  const q = ftsQuery(url.searchParams.get("q"));
  const source = url.searchParams.get("source");
  const kind = url.searchParams.get("kind");
  const where = [];
  const binds = [];
  if (source && SOURCES[source]) {
    where.push("d.source = ?");
    binds.push(source);
  }
  if (kind && KINDS.includes(kind)) {
    where.push("d.kind = ?");
    binds.push(kind);
  }

  if (!q) {
    const rows = (
      await env.DB.prepare(
        `SELECT d.id, d.source, d.path, d.name, d.kind, d.text_status, d.modified, d.pages FROM docs d
         ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY d.source, d.path LIMIT 300`,
      )
        .bind(...binds)
        .all()
    ).results;
    return json({ query: "", results: withLinks(rows) });
  }
  const rows = (
    await env.DB.prepare(
      `SELECT d.id, d.source, d.path, d.name, d.kind, d.text_status, d.modified, d.pages,
              snippet(docs_fts, 2, char(2), char(3), ' ... ', 18) AS snippet
       FROM docs_fts JOIN docs d ON d.id = docs_fts.rowid
       WHERE docs_fts MATCH ? ${where.length ? "AND " + where.join(" AND ") : ""}
       ORDER BY bm25(docs_fts, 8.0, 3.0, 1.0) LIMIT 60`,
    )
      .bind(q, ...binds)
      .all()
  ).results;
  return json({ query: q, results: withLinks(rows) });
}

/* Copies of one certificate (same number and expiry, or same standard and dates)
   share a group, so one confirmation covers them all. */
export function certGroup(r) {
  const no = String(r.cert_no || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (no.length >= 4) return `no:${no}|${r.expires || ""}`;
  if (r.standard && (r.issued || r.expires)) return `std:${r.standard}|${r.issued || ""}|${r.expires || ""}`;
  return `doc:${r.doc_id}`;
}

/* A clean read: every field found, dates unambiguous, from a PDF's own text layer
   (not OCR). Bid checks may use it before an editor confirms it, labelled as such. */
export function cleanRead(r, detected) {
  return (
    !r.confirmed_at &&
    r.text_status === "ok" &&
    !!(r.standard && r.issuer && r.cert_no && r.issued && r.expires) &&
    !((detected && detected.ambiguousDates) || []).length &&
    r.issued < r.expires
  );
}

async function certs(env) {
  const rows = (
    await env.DB.prepare(
      `SELECT c.*, d.source, d.path, d.name, d.modified, d.text_status FROM certs c JOIN docs d ON d.id = c.doc_id
       ORDER BY c.standard IS NULL, c.standard, c.expires`,
    ).all()
  ).results;
  return json({
    results: withLinks(rows).map((r) => {
      const detected = JSON.parse(r.detected || "{}");
      return { ...r, detected, group: certGroup(r), auto: cleanRead(r, detected) };
    }),
  });
}

async function docText(env, id) {
  const row = await env.DB.prepare("SELECT d.name, d.text_status, f.body FROM docs d JOIN docs_fts f ON f.rowid = d.id WHERE d.id = ?").bind(id).first();
  if (!row) throw new HttpError(404, "no such file");
  return json({ name: row.name, textStatus: row.text_status, text: String(row.body || "").slice(0, 12000) });
}

async function editCert(env, me, docId, req) {
  const b = await readJson(req, 20_000);
  const row = await env.DB.prepare("SELECT doc_id FROM certs WHERE doc_id = ?").bind(docId).first();
  if (!row) throw new HttpError(404, "no such certificate");
  const date = (v, label) => {
    if (v == null || v === "") return null;
    if (typeof v !== "string" || !DATE_RE.test(v) || isNaN(new Date(v + "T00:00:00Z"))) throw new HttpError(400, label + " must be YYYY-MM-DD");
    return v;
  };
  const f = {
    standard: str(b.standard, 120).trim() || null,
    rating: str(b.rating, 80).trim() || null,
    issuer: str(b.issuer, 120).trim() || null,
    cert_no: str(b.cert_no, 80).trim() || null,
    issued: date(b.issued, "Issued"),
    expires: date(b.expires, "Expires"),
    scope_note: str(b.scope_note, 1000).trim() || null,
  };
  const confirm = b.confirmed !== false;
  // copies of the same certificate, confirmed together
  const ids = [docId, ...(Array.isArray(b.also) ? b.also.filter((x) => Number.isInteger(x) && x > 0 && x !== docId).slice(0, 100) : [])];
  const now = Date.now();
  await env.DB.batch(
    ids.map((id) =>
      env.DB.prepare(
        `UPDATE certs SET standard = ?, rating = ?, issuer = ?, cert_no = ?, issued = ?, expires = ?, scope_note = ?,
           confirmed_by = ?, confirmed_at = ? WHERE doc_id = ?`,
      ).bind(f.standard, f.rating, f.issuer, f.cert_no, f.issued, f.expires, f.scope_note, confirm ? me : null, confirm ? now : null, id),
    ),
  );
  await audit(env, me, confirm ? "cert-confirm" : "cert-unconfirm", { docId, also: ids.slice(1), ...f });
  return json({ ok: true });
}

/* ---------- bids ---------- */

const ITEM_STATUS = ["not-reviewed", "comply", "partial", "not-comply", "na", "clarify"];
const DECISIONS = ["open", "bid", "no-bid"];
const MAX_ANALYSIS = 1_800_000; // characters; D1 rows are limited to 2 MB

function cleanEvidence(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 10)
    .map((e) => ({ source: SOURCES[e && e.source] ? e.source : null, path: cleanPath(e && e.path), name: str(e && e.name, 200) }))
    .filter((e) => e.source && e.path);
}

function cleanSmallJson(v, max = 4000) {
  if (v == null) return null;
  const t = JSON.stringify(v);
  if (t.length > max) throw new HttpError(413, "entry too large");
  return t;
}

/* Site specifications grids, newest file first. */
async function siteSpecs(env) {
  const rows = (
    await env.DB.prepare(
      `SELECT s.doc_id, s.data, s.read_at, d.source, d.path, d.name, d.modified
       FROM site_specs s JOIN docs d ON d.id = s.doc_id WHERE s.data IS NOT NULL ORDER BY d.modified DESC`,
    ).all()
  ).results;
  return json({
    results: rows.map((r) => {
      const g = JSON.parse(r.data);
      return {
        doc_id: r.doc_id,
        source: r.source,
        path: r.path,
        name: r.name,
        modified: r.modified,
        read_at: r.read_at,
        url: fileUrl(r.source, r.path),
        sheet: g.sheet,
        sites: g.sites,
        rows: g.rows.filter((x) => !restrictedRow(x.label)),
      };
    }),
  });
}

async function listBids(env) {
  const rows = (
    await env.DB.prepare(
      `SELECT b.id, b.title, b.entity, b.ref_no, b.abc, b.deadline, b.decision, b.created_by, b.created_at, b.updated_by, b.updated_at,
              (SELECT COUNT(*) FROM bid_items i WHERE i.bid_id = b.id AND i.status <> 'not-reviewed') AS reviewed,
              (SELECT COUNT(*) FROM bid_items i WHERE i.bid_id = b.id AND i.status IN ('not-comply', 'clarify')) AS flagged
       FROM bids b ORDER BY b.created_at DESC LIMIT 200`,
    ).all()
  ).results;
  return json({ results: rows });
}

async function createBid(env, me, req) {
  const b = await readJson(req, MAX_ANALYSIS + 50_000);
  const a = b.analysis;
  if (!a || typeof a !== "object" || !Array.isArray(a.requirements) || !Array.isArray(a.bulletins) || typeof a.facts !== "object")
    throw new HttpError(400, "analysis missing");
  const analysis = JSON.stringify(a);
  if (analysis.length > MAX_ANALYSIS) throw new HttpError(413, "analysis too large");
  const f = a.facts || {};
  const fact = (k, max = 300) => str(f[k] && f[k].value, max) || null;
  const title = str(b.title, 200).trim() || fact("title", 200) || "Untitled bid";
  const abc = Number.isFinite(f.abc && f.abc.value) ? f.abc.value : null;
  const now = Date.now();
  const r = await env.DB.prepare(
    `INSERT INTO bids (title, entity, ref_no, abc, deadline, analysis, created_by, created_at, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  )
    .bind(title, fact("entity"), fact("refNo", 120), abc, fact("deadline", 200), analysis, me, now, me, now)
    .first();
  await audit(env, me, "bid-create", { id: r.id, title, files: (a.files || []).map((x) => str(x && x.name, 200)) });
  return json({ id: r.id }, 201);
}

async function getBid(env, id) {
  const bid = await env.DB.prepare("SELECT * FROM bids WHERE id = ?").bind(id).first();
  if (!bid) throw new HttpError(404, "no such bid");
  const items = (await env.DB.prepare("SELECT item, status, note, evidence, updated_by, updated_at FROM bid_items WHERE bid_id = ?").bind(id).all()).results;
  return json({
    ...bid,
    analysis: JSON.parse(bid.analysis),
    slcc: bid.slcc ? JSON.parse(bid.slcc) : null,
    delivery: bid.delivery ? JSON.parse(bid.delivery) : null,
    sites: bid.sites ? JSON.parse(bid.sites) : [],
    items: items.map((i) => ({ ...i, evidence: i.evidence ? JSON.parse(i.evidence) : [] })),
  });
}

async function editBid(env, me, id, req) {
  const b = await readJson(req, 20_000);
  const bid = await env.DB.prepare("SELECT id FROM bids WHERE id = ?").bind(id).first();
  if (!bid) throw new HttpError(404, "no such bid");
  const sets = [];
  const binds = [];
  const detail = { id };
  if ("title" in b) {
    const t = str(b.title, 200).trim();
    if (!t) throw new HttpError(400, "title required");
    sets.push("title = ?"), binds.push(t), (detail.title = t);
  }
  if ("slcc" in b) sets.push("slcc = ?"), binds.push(cleanSmallJson(b.slcc)), (detail.slcc = b.slcc);
  if ("delivery" in b) sets.push("delivery = ?"), binds.push(cleanSmallJson(b.delivery)), (detail.delivery = b.delivery);
  if ("sites" in b) {
    if (!Array.isArray(b.sites)) throw new HttpError(400, "sites must be a list");
    const list = [...new Set(b.sites.map((x) => str(x, 120).trim()).filter(Boolean))].slice(0, 40);
    sets.push("sites = ?"), binds.push(JSON.stringify(list)), (detail.sites = list);
  }
  if ("decision" in b) {
    if (!DECISIONS.includes(b.decision)) throw new HttpError(400, "decision must be one of " + DECISIONS.join(", "));
    const note = str(b.decision_note, 2000).trim() || null;
    sets.push("decision = ?, decision_note = ?, decision_by = ?, decision_at = ?");
    binds.push(b.decision, note, me, Date.now());
    Object.assign(detail, { decision: b.decision, note });
  }
  if (!sets.length) throw new HttpError(400, "nothing to change");
  sets.push("updated_by = ?, updated_at = ?");
  binds.push(me, Date.now());
  await env.DB.prepare(`UPDATE bids SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, id).run();
  await audit(env, me, "bid-edit", detail);
  return json({ ok: true });
}

async function putItem(env, me, id, item, req) {
  const b = await readJson(req, 20_000);
  if (!/^[rb]:[\w.:#-]{1,120}$/.test(item)) throw new HttpError(400, "bad item id");
  if (!ITEM_STATUS.includes(b.status)) throw new HttpError(400, "status must be one of " + ITEM_STATUS.join(", "));
  const bid = await env.DB.prepare("SELECT id FROM bids WHERE id = ?").bind(id).first();
  if (!bid) throw new HttpError(404, "no such bid");
  const note = str(b.note, 4000).trim() || null;
  const evidence = cleanEvidence(b.evidence);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO bid_items (bid_id, item, status, note, evidence, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (bid_id, item) DO UPDATE SET status = excluded.status, note = excluded.note, evidence = excluded.evidence,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    ).bind(id, item, b.status, note, JSON.stringify(evidence), me, now),
    env.DB.prepare("UPDATE bids SET updated_by = ?, updated_at = ? WHERE id = ?").bind(me, now, id),
  ]);
  await audit(env, me, "bid-item", { id, item, status: b.status, note, evidence: evidence.length });
  return json({ ok: true, updated_by: me, updated_at: now, evidence });
}

async function deleteBid(env, me, editor, id) {
  const bid = await env.DB.prepare("SELECT id, title, created_by FROM bids WHERE id = ?").bind(id).first();
  if (!bid) throw new HttpError(404, "no such bid");
  if (!editor && bid.created_by !== me) throw new HttpError(403, "only the person who created this bid or an editor can delete it");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM bid_items WHERE bid_id = ?").bind(id),
    env.DB.prepare("DELETE FROM bids WHERE id = ?").bind(id),
  ]);
  await audit(env, me, "bid-delete", { id, title: bid.title });
  return json({ ok: true });
}

/* Evidence suggestions: the top files in the library for each requirement's terms. */
async function searchBatch(env, req) {
  const b = await readJson(req, 200_000);
  if (!Array.isArray(b.queries) || b.queries.length > 100) throw new HttpError(400, "queries must be a list of at most 100");
  const jobs = [];
  for (const q of b.queries) {
    const fts = ftsAny(q && q.terms);
    if (!fts) continue;
    jobs.push({ key: str(q.key, 140), fts });
  }
  const stmts = jobs.map((j) =>
    env.DB.prepare(
      `SELECT d.id, d.source, d.path, d.name, d.kind FROM docs_fts JOIN docs d ON d.id = docs_fts.rowid
       WHERE docs_fts MATCH ? ORDER BY bm25(docs_fts, 8.0, 3.0, 1.0) LIMIT 10`,
    ).bind(j.fts),
  );
  const out = {};
  if (stmts.length) {
    const res = await env.DB.batch(stmts);
    // budgets, projections, capacity and pricing files are never suggested as evidence
    res.forEach((r, i) => (out[jobs[i].key] = withLinks(r.results.filter((x) => !restrictedFile(x.path)).slice(0, 3))));
  }
  return json({ results: out });
}

/* ---------- router ---------- */

async function api(req, env, me, url) {
  const editor = editorsOf(env).includes(me);
  const p = url.pathname;
  const m = req.method;

  if (m !== "GET" && m !== "HEAD") {
    const origin = req.headers.get("origin");
    if (origin && origin !== url.origin) throw new HttpError(403, "cross-origin request refused");
  }

  if (p === "/api/me" && m === "GET") return json({ email: me, editor, build: buildStamp(env) });
  if (p === "/api/sources" && m === "GET") return json({ sources: await sourcesSummary(env) });
  if (p === "/api/search" && m === "GET") return search(env, url);
  if (p === "/api/certs" && m === "GET") return certs(env);
  if (p === "/api/sitespecs" && m === "GET") return siteSpecs(env);
  let d = p.match(/^\/api\/docs\/(\d+)\/text$/);
  if (d && m === "GET") return docText(env, Number(d[1]));
  if (p === "/api/search/batch" && m === "POST") return searchBatch(env, req);
  if (p === "/api/bids" && m === "GET") return listBids(env);
  if (p === "/api/bids" && m === "POST") return createBid(env, me, req);

  let s = p.match(/^\/api\/sources\/([a-z-]+)\/(manifest|docs|complete)$/);
  if (s && m === "POST") {
    if (!editor) throw new HttpError(403, "only editors can sync the library");
    if (!SOURCES[s[1]]) throw new HttpError(404, "unknown source");
    if (s[2] === "manifest") return manifest(env, me, s[1], req);
    if (s[2] === "docs") return ingest(env, me, s[1], req);
    return complete(env, me, s[1], req);
  }
  s = p.match(/^\/api\/certs\/(\d+)$/);
  if (s && m === "PATCH") {
    if (!editor) throw new HttpError(403, "only editors can confirm certificates");
    return editCert(env, me, Number(s[1]), req);
  }
  s = p.match(/^\/api\/bids\/(\d+)$/);
  if (s) {
    const id = Number(s[1]);
    if (m === "GET") return getBid(env, id);
    if (m === "PATCH") return editBid(env, me, id, req);
    if (m === "DELETE") return deleteBid(env, me, editor, id);
  }
  s = p.match(/^\/api\/bids\/(\d+)\/items\/([^/]+)$/);
  if (s && m === "PUT") return putItem(env, me, Number(s[1]), decodeURIComponent(s[2]), req);
  throw new HttpError(404, "not found");
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const who = devIdentity(req, env) || (await verifyAccess(req, env));
    if (!who.email) {
      if (url.pathname.startsWith("/api/")) return withSecurity(json({ error: who.error }, who.status));
      if (who.error === "not-configured")
        return page(503, "Not configured yet", "This app only opens behind Cloudflare Access. Set ACCESS_TEAM_DOMAIN and ACCESS_AUD for the bid-check Worker.");
      if (who.error === "keys-unavailable") return page(503, "Sign-in check unavailable", "The Access signing keys could not be loaded. Try again in a minute.");
      return page(who.status, "Sign in required", "Open this app through its VITRO address so Cloudflare Access can sign you in.");
    }
    if (url.pathname.startsWith("/api/")) {
      try {
        return withSecurity(await api(req, env, who.email, url));
      } catch (e) {
        if (e instanceof HttpError) return withSecurity(json({ error: e.message }, e.status));
        console.error(e);
        return withSecurity(json({ error: "server error" }, 500));
      }
    }
    if (req.method !== "GET" && req.method !== "HEAD") return withSecurity(new Response("Method not allowed", { status: 405 }));
    return withSecurity(await env.ASSETS.fetch(req));
  },
};
