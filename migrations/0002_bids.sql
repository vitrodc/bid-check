-- Phase 2: bid checks. A bid holds the analysis of one TOR (Terms of Reference)
-- package, made in the browser: facts from the Bid Data Sheet, the numbered
-- requirements and the bid bulletin items. Source files are not stored.
CREATE TABLE bids (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  entity TEXT,
  ref_no TEXT,
  abc REAL,                 -- Approved Budget for the Contract, PHP, as read from the documents
  deadline TEXT,            -- bid submission deadline as written in the documents
  decision TEXT NOT NULL DEFAULT 'open',   -- open | bid | no-bid
  decision_note TEXT,
  decision_by TEXT,
  decision_at INTEGER,
  slcc TEXT,                -- JSON: the reviewer's Single Largest Completed Contract entry
  delivery TEXT,            -- JSON: the reviewer's delivery lead-time assessment
  analysis TEXT NOT NULL,   -- JSON from public/lib/analyze.js
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_by TEXT,
  updated_at INTEGER
);
CREATE INDEX bids_created ON bids (created_at);

-- Review state per requirement ("r:<key>") or bulletin item ("b:<n>").
CREATE TABLE bid_items (
  bid_id INTEGER NOT NULL REFERENCES bids (id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  status TEXT NOT NULL,     -- not-reviewed | comply | partial | not-comply | na | clarify
  note TEXT,
  evidence TEXT,            -- JSON list of { source, path, name }
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (bid_id, item)
);
