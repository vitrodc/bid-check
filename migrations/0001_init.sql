-- Evidence library: files indexed from the presales OneDrive folders.
CREATE TABLE IF NOT EXISTS sources (
  id          TEXT PRIMARY KEY,           -- 'plans-certs' | 'specs'
  root_name   TEXT,                       -- folder name the editor picked
  synced_at   INTEGER,                    -- ms since epoch
  synced_by   TEXT,
  file_count  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS docs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source      TEXT NOT NULL,
  path        TEXT NOT NULL,              -- relative to the source folder, '/' separated
  name        TEXT NOT NULL,
  ext         TEXT NOT NULL,
  size        INTEGER NOT NULL,
  modified    INTEGER NOT NULL,           -- file lastModified, ms
  kind        TEXT NOT NULL,              -- certificate | plan | specification | document
  text_status TEXT NOT NULL,              -- ok | scanned | name-only | error
  pages       INTEGER,
  chars       INTEGER NOT NULL DEFAULT 0,
  indexed_at  INTEGER NOT NULL,
  indexed_by  TEXT NOT NULL,
  UNIQUE (source, path)
);
CREATE INDEX IF NOT EXISTS docs_kind ON docs(kind);

-- Full-text index; rowid = docs.id.
CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(name, path, body, tokenize = 'porter unicode61');

-- Certificate register. Fields start as detected from the file text and become
-- authoritative only when an editor confirms them.
CREATE TABLE IF NOT EXISTS certs (
  doc_id       INTEGER PRIMARY KEY REFERENCES docs(id) ON DELETE CASCADE,
  standard     TEXT,
  rating       TEXT,
  issuer       TEXT,
  cert_no      TEXT,
  issued       TEXT,                      -- YYYY-MM-DD
  expires      TEXT,                      -- YYYY-MM-DD
  scope_note   TEXT,
  detected     TEXT NOT NULL,             -- JSON of the latest automatic reading
  confirmed_by TEXT,
  confirmed_at INTEGER
);

CREATE TABLE IF NOT EXISTS audit (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     INTEGER NOT NULL,
  email  TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT
);
