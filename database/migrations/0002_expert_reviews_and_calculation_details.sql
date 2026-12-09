-- Add case-level expert assessments and line-by-line calculation provenance.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS case_employment_reviews (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES expert_cases(id),
  employment_period_id TEXT NOT NULL REFERENCES employment_periods(id),
  handbook_version_id TEXT REFERENCES handbook_versions(id),
  employer_handbook_job_id TEXT REFERENCES handbook_jobs(id),
  recorded_title TEXT,
  expert_assessed_title TEXT,
  recorded_group INTEGER,
  expert_assessed_group INTEGER,
  duties_assessment TEXT NOT NULL,
  rationale TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW'
    CHECK (review_status IN ('NEEDS_REVIEW','SUPPORTED','DISPUTED','INCONCLUSIVE')),
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL,
  CHECK (
    review_status = 'NEEDS_REVIEW'
    OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_case_employment_reviews_case
  ON case_employment_reviews(case_id, employment_period_id);

CREATE TABLE IF NOT EXISTS case_review_evidence (
  review_id TEXT NOT NULL REFERENCES case_employment_reviews(id),
  document_id TEXT NOT NULL REFERENCES documents(id),
  evidence_note TEXT,
  PRIMARY KEY (review_id, document_id)
);

-- Multiple wage-table / seniority / approved scheme versions may be inputs to one run.
CREATE TABLE IF NOT EXISTS calculation_run_sources (
  calculation_run_id TEXT NOT NULL REFERENCES calculation_runs(id),
  wage_source_version_id TEXT NOT NULL REFERENCES wage_source_versions(id),
  source_role TEXT NOT NULL,
  PRIMARY KEY (calculation_run_id, wage_source_version_id, source_role)
);

-- Each line preserves the exact calculation component, period and formula inputs.
CREATE TABLE IF NOT EXISTS calculation_run_items (
  id TEXT PRIMARY KEY,
  calculation_run_id TEXT NOT NULL REFERENCES calculation_runs(id),
  sort_order INTEGER NOT NULL DEFAULT 0,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  component_code TEXT NOT NULL,
  component_title TEXT NOT NULL,
  formula_code TEXT NOT NULL,
  formula_version TEXT NOT NULL,
  input_snapshot_json TEXT NOT NULL,
  amount_minor_units INTEGER NOT NULL,
  currency_code TEXT NOT NULL,
  amount_unit TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (period_end >= period_start)
);
CREATE INDEX IF NOT EXISTS idx_calculation_run_items_run
  ON calculation_run_items(calculation_run_id, sort_order);

-- Export records are immutable references to private object storage.
CREATE TABLE IF NOT EXISTS case_report_exports (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES expert_cases(id),
  calculation_run_id TEXT REFERENCES calculation_runs(id),
  report_type TEXT NOT NULL,
  report_version TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  checksum_sha256 TEXT NOT NULL,
  generated_by TEXT REFERENCES users(id),
  generated_at TEXT NOT NULL,
  UNIQUE (case_id, report_type, report_version)
);
CREATE INDEX IF NOT EXISTS idx_case_report_exports_case
  ON case_report_exports(case_id, generated_at);
