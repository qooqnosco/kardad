-- Link every Social Security row to the employment period it evidences.
-- This prevents contributions for unrelated employers from being used in a
-- specific employer's wage-classification comparison.
ALTER TABLE case_wage_service_periods
  ADD COLUMN employment_period_id TEXT REFERENCES employment_periods(id);

CREATE INDEX IF NOT EXISTS idx_case_wage_service_periods_employment
  ON case_wage_service_periods(employment_period_id, period_start, period_end);

-- A calculation run may use multiple yearly employer handbook versions.
-- Keep every version relationally linked to the run for full source provenance.
CREATE TABLE IF NOT EXISTS calculation_run_handbook_sources (
  calculation_run_id TEXT NOT NULL REFERENCES calculation_runs(id) ON DELETE CASCADE,
  handbook_version_id TEXT NOT NULL REFERENCES handbook_versions(id),
  source_role TEXT NOT NULL DEFAULT 'WAGE_TABLE'
    CHECK (source_role IN ('WAGE_TABLE','JOB_CATALOG','SUPPLEMENTAL')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (calculation_run_id, handbook_version_id, source_role)
);

CREATE INDEX IF NOT EXISTS idx_calculation_run_handbook_sources_version
  ON calculation_run_handbook_sources(handbook_version_id, calculation_run_id);

CREATE TRIGGER IF NOT EXISTS trg_calculation_run_handbook_source_track
BEFORE INSERT ON calculation_run_handbook_sources
WHEN COALESCE((SELECT assessment_id FROM calculation_runs WHERE id = NEW.calculation_run_id), '') = ''
  OR (SELECT calculation_track FROM calculation_runs WHERE id = NEW.calculation_run_id) <> 'EMPLOYER_HANDBOOK'
BEGIN
  SELECT RAISE(ABORT, 'handbook_source_requires_employer_track');
END;

CREATE TRIGGER IF NOT EXISTS trg_calculation_run_handbook_source_employer
BEFORE INSERT ON calculation_run_handbook_sources
WHEN COALESCE((
  SELECT employer_id
  FROM case_wage_assessments
  WHERE id = (SELECT assessment_id FROM calculation_runs WHERE id = NEW.calculation_run_id)
), '') <> COALESCE((
  SELECT catalog.employer_id
  FROM handbook_versions hv
  JOIN employer_job_catalogs catalog ON catalog.id = hv.catalog_id
  WHERE hv.id = NEW.handbook_version_id
), '')
BEGIN
  SELECT RAISE(ABORT, 'handbook_source_employer_mismatch');
END;
