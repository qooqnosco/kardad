-- Preserve every national-scheme source version used by a multi-year calculation.
-- The main calculation_runs.national_scheme_version_id remains an anchor reference;
-- this relation records the complete immutable source set used by the run.
CREATE TABLE IF NOT EXISTS calculation_run_national_sources (
  calculation_run_id TEXT NOT NULL REFERENCES calculation_runs(id) ON DELETE CASCADE,
  wage_source_version_id TEXT NOT NULL REFERENCES wage_source_versions(id),
  source_role TEXT NOT NULL DEFAULT 'NATIONAL_SCHEME'
    CHECK (source_role IN ('NATIONAL_SCHEME','SUPPLEMENTAL')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (calculation_run_id, wage_source_version_id, source_role)
);

CREATE INDEX IF NOT EXISTS idx_calculation_run_national_sources_version
  ON calculation_run_national_sources(wage_source_version_id, calculation_run_id);
