-- Version metadata used to distinguish manual tables and retain editor provenance.
ALTER TABLE employer_wage_tables
  ADD COLUMN entry_method TEXT NOT NULL DEFAULT 'EXCEL'
  CHECK (entry_method IN ('EXCEL', 'MANUAL'));

ALTER TABLE employer_wage_tables ADD COLUMN last_edited_at TEXT;
ALTER TABLE employer_wage_tables ADD COLUMN last_edited_by TEXT REFERENCES users(id);
