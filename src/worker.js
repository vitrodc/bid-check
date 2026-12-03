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
     certificate register (/api/certs). Editors confirm certificate details. */

import { verifyAccess, devIdentity } from "./access.js";
import { SOURCES, fileUrl } from "./sources.js";
import { ftsQuery } from "./search.js";

const KINDS = ["certificate", "plan", "specification", "document"];
const TEXT_STATUS = ["ok", "scanned", "name-only", "error"];
const MAX_BODY = 400_000; // characters of extracted text kept per file
const MAX_MANIFEST = 20_000;
const MAX_DOCS_PER_CALL = 25;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const SECURITY = {
  "content-security-policy":
    "default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self'; img-src 'self' data:; " +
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

async function manifest(env, me, sourceId, req) {
  const b = await readJson(req);
  if (!Array.isArray(b.files) || b.files.length > MAX_MANIFEST) throw new HttpError(400, "files must be a list of at most " + MAX_MANIFEST);
  const incoming = new Map();
  for (const f of b.files) {
    const path = cleanPath(f && f.path);
    if (path) incoming.set(path, { size: int(f.size), modified: int(f.modified) });
  }
  const existing = (
    await env.DB.prepare("SELECT id, path, size, modified, text_status FROM docs WHERE source = ?").bind(sourceId).all()
  ).results;
  const known = new Map(existing.map((r) => [r.path, r]));

  const need = [];
  for (const [path, f] of incoming) {
    const k = known.get(path);
    if (b.force || !k || k.size !== f.size || k.modified !== f.modified || k.text_status === "error") need.push(path);
  }
  const gone = existing.filter((r) => !incoming.has(r.path));
  for (let i = 0; i < gone.length; i += 30) {
    const chunk = gone.slice(i, i + 30);
    const stmts = [];
    for (const r of chunk) {
      stmts.push(env.DB.prepare("DELETE FROM certs WHERE doc_id = ?").bind(r.id));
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

async function certs(env) {
  const rows = (
    await env.DB.prepare(
      `SELECT c.*, d.source, d.path, d.name, d.modified, d.text_status FROM certs c JOIN docs d ON d.id = c.doc_id
       ORDER BY c.standard IS NULL, c.standard, c.expires`,
    ).all()
  ).results;
  return json({
    results: withLinks(rows).map((r) => ({ ...r, detected: JSON.parse(r.detected || "{}") })),
  });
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
  await env.DB.prepare(
    `UPDATE certs SET standard = ?, rating = ?, issuer = ?, cert_no = ?, issued = ?, expires = ?, scope_note = ?,
       confirmed_by = ?, confirmed_at = ? WHERE doc_id = ?`,
  )
    .bind(f.standard, f.rating, f.issuer, f.cert_no, f.issued, f.expires, f.scope_note, confirm ? me : null, confirm ? Date.now() : null, docId)
    .run();
  await audit(env, me, confirm ? "cert-confirm" : "cert-unconfirm", { docId, ...f });
  return json({ ok: true });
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
