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

CREATE TRIGGER IF NOT EXISTS trg_calculation_run_national_source_track
BEFORE INSERT ON calculation_run_national_sources
WHEN COALESCE((SELECT assessment_id FROM calculation_runs WHERE id = NEW.calculation_run_id), '') = ''
  OR (SELECT calculation_track FROM calculation_runs WHERE id = NEW.calculation_run_id) <> 'NATIONAL_SCHEME'
BEGIN
  SELECT RAISE(ABORT, 'national_source_requires_national_track');
END;

CREATE TRIGGER IF NOT EXISTS trg_calculation_run_national_source_type
BEFORE INSERT ON calculation_run_national_sources
WHEN COALESCE((
  SELECT ws.source_type
  FROM wage_source_versions wsv
  JOIN wage_sources ws ON ws.id = wsv.source_id
  WHERE wsv.id = NEW.wage_source_version_id
), '') <> 'NATIONAL_SCHEME'
BEGIN
  SELECT RAISE(ABORT, 'national_source_type_mismatch');
END;
