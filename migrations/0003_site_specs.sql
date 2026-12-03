-- Site specifications read as a grid from a workbook such as "VITRO Specifications
-- Table": one entry per workbook, with the site names and the specification rows
-- (label, benchmark, value per site). data is NULL when the workbook was checked and
-- is not a site specifications table. Capacity and customer-base rows are never stored.
CREATE TABLE site_specs (
  doc_id INTEGER PRIMARY KEY REFERENCES docs(id) ON DELETE CASCADE,
  data TEXT,
  read_at INTEGER NOT NULL
);

-- The sites a bid is being answered for (JSON list of site names from site_specs).
ALTER TABLE bids ADD COLUMN sites TEXT;
