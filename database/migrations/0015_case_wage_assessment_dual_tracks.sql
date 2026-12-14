-- Case-based, dual-track wage expertise assessment.
-- One assessment revision captures a single worker/employer/case evidence snapshot.
-- Each track (employer handbook and national scheme) has its own group timeline and calculation run.

CREATE TABLE IF NOT EXISTS case_wage_assessments (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES expert_cases(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL,
  employer_id TEXT NOT NULL REFERENCES employers(id),
  revision_number INTEGER NOT NULL CHECK (revision_number > 0),
  supersedes_assessment_id TEXT REFERENCES case_wage_assessments(id),
  assessment_date TEXT NOT NULL,
  current_wage_amount_rial_hundredths INTEGER
    CHECK (current_wage_amount_rial_hundredths IS NULL OR current_wage_amount_rial_hundredths >= 0),
  current_wage_unit TEXT NOT NULL DEFAULT 'RIAL_PER_MONTH'
    CHECK (current_wage_unit IN ('RIAL_PER_DAY','RIAL_PER_MONTH')),
  current_wage_period_start TEXT,
  current_wage_period_end TEXT,
  current_wage_components_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','NEEDS_REVIEW','PARTIALLY_CALCULATED','COMPLETED','FINALIZED','CANCELLED')),
  notes TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finalized_at TEXT,
  UNIQUE (case_id, worker_id, employer_id, revision_number),
  FOREIGN KEY (case_id, worker_id)
    REFERENCES case_workers(case_id, worker_id) ON DELETE CASCADE,
  CHECK (
    current_wage_period_end IS NULL
    OR current_wage_period_start IS NULL
    OR current_wage_period_end >= current_wage_period_start
  ),
  CHECK (status <> 'FINALIZED' OR finalized_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_case_wage_assessments_case_worker
  ON case_wage_assessments(case_id, worker_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_case_wage_assessments_employer
  ON case_wage_assessments(employer_id, assessment_date DESC);

-- One row represents a period during which the compared titles/groups and the
-- applicable wage-table version are stable. Create a new row when a group,
-- job title, handbook version, or national source version changes.
CREATE TABLE IF NOT EXISTS case_wage_assessment_periods (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES case_wage_assessments(id) ON DELETE CASCADE,
  employment_period_id TEXT REFERENCES employment_periods(id),
  calculation_track TEXT NOT NULL
    CHECK (calculation_track IN ('EMPLOYER_HANDBOOK','NATIONAL_SCHEME')),
  period_start TEXT NOT NULL,
  period_end TEXT,
  employer_job_title TEXT,
  expert_job_title TEXT,
  employer_assigned_group INTEGER
    CHECK (employer_assigned_group IS NULL OR employer_assigned_group BETWEEN 1 AND 20),
  expert_assessed_group INTEGER
    CHECK (expert_assessed_group IS NULL OR expert_assessed_group BETWEEN 1 AND 20),
  handbook_version_id TEXT REFERENCES handbook_versions(id),
  national_scheme_version_id TEXT REFERENCES wage_source_versions(id),
  rationale TEXT,
  review_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW'
    CHECK (review_status IN ('NEEDS_REVIEW','SUPPORTED','DISPUTED','INCONCLUSIVE')),
  created_at TEXT NOT NULL,
  CHECK (period_end IS NULL OR period_end >= period_start),
  CHECK (
    (calculation_track = 'EMPLOYER_HANDBOOK'
      AND handbook_version_id IS NOT NULL
      AND national_scheme_version_id IS NULL)
    OR
    (calculation_track = 'NATIONAL_SCHEME'
      AND national_scheme_version_id IS NOT NULL
      AND handbook_version_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_case_wage_assessment_periods_timeline
  ON case_wage_assessment_periods(assessment_id, calculation_track, period_start);

CREATE INDEX IF NOT EXISTS idx_case_wage_assessment_periods_handbook
  ON case_wage_assessment_periods(handbook_version_id, period_start);

CREATE INDEX IF NOT EXISTS idx_case_wage_assessment_periods_national
  ON case_wage_assessment_periods(national_scheme_version_id, period_start);

-- Documents are linked with an explicit evidentiary role. Extraction is stored
-- separately from expert verification; OCR output is never treated as approved
-- evidence merely because it was extracted.
CREATE TABLE IF NOT EXISTS case_wage_assessment_evidence (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES case_wage_assessments(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES documents(id),
  evidence_role TEXT NOT NULL
    CHECK (evidence_role IN (
      'PAYSLIP',
      'EMPLOYMENT_ORDER',
      'SOCIAL_SECURITY_HISTORY',
      'EMPLOYER_HANDBOOK',
      'NATIONAL_SCHEME_SOURCE',
      'CONTRACT',
      'OTHER'
    )),
  period_start TEXT,
  period_end TEXT,
  extraction_status TEXT NOT NULL DEFAULT 'NOT_EXTRACTED'
    CHECK (extraction_status IN ('NOT_EXTRACTED','EXTRACTED','FAILED')),
  review_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW'
    CHECK (review_status IN ('NEEDS_REVIEW','VERIFIED','REJECTED')),
  extracted_data_json TEXT NOT NULL DEFAULT '{}',
  verified_by TEXT REFERENCES users(id),
  verified_at TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  CHECK (period_end IS NULL OR period_start IS NULL OR period_end >= period_start),
  CHECK (
    review_status <> 'VERIFIED'
    OR (verified_by IS NOT NULL AND verified_at IS NOT NULL)
  ),
  UNIQUE (assessment_id, document_id, evidence_role)
);

CREATE INDEX IF NOT EXISTS idx_case_wage_evidence_assessment
  ON case_wage_assessment_evidence(assessment_id, evidence_role, created_at);

-- Structured fields from one or more payslips. Amounts use integer hundredths
-- of a Rial to avoid binary floating-point money calculations. Full extracted
-- components remain available in the JSON snapshots for audit/export.
CREATE TABLE IF NOT EXISTS case_wage_pay_periods (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES case_wage_assessments(id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL REFERENCES case_wage_assessment_evidence(id) ON DELETE CASCADE,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  paid_days INTEGER CHECK (paid_days IS NULL OR paid_days BETWEEN 0 AND 366),
  job_wage_rial_hundredths INTEGER
    CHECK (job_wage_rial_hundredths IS NULL OR job_wage_rial_hundredths >= 0),
  seniority_wage_rial_hundredths INTEGER
    CHECK (seniority_wage_rial_hundredths IS NULL OR seniority_wage_rial_hundredths >= 0),
  base_wage_rial_hundredths INTEGER
    CHECK (base_wage_rial_hundredths IS NULL OR base_wage_rial_hundredths >= 0),
  gross_pay_rial_hundredths INTEGER
    CHECK (gross_pay_rial_hundredths IS NULL OR gross_pay_rial_hundredths >= 0),
  net_pay_rial_hundredths INTEGER
    CHECK (net_pay_rial_hundredths IS NULL OR net_pay_rial_hundredths >= 0),
  other_components_json TEXT NOT NULL DEFAULT '{}',
  deductions_json TEXT NOT NULL DEFAULT '{}',
  review_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW'
    CHECK (review_status IN ('NEEDS_REVIEW','VERIFIED','REJECTED')),
  created_at TEXT NOT NULL,
  CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS idx_case_wage_pay_periods_assessment
  ON case_wage_pay_periods(assessment_id, period_start);

-- Detailed social-insurance service records. One uploaded history file may
-- produce many monthly/period rows; days and reported wages are preserved per row.
CREATE TABLE IF NOT EXISTS case_wage_service_periods (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES case_wage_assessments(id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL REFERENCES case_wage_assessment_evidence(id) ON DELETE CASCADE,
  source_row_number INTEGER,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  insured_days INTEGER NOT NULL CHECK (insured_days BETWEEN 0 AND 366),
  reported_wage_rial_hundredths INTEGER
    CHECK (reported_wage_rial_hundredths IS NULL OR reported_wage_rial_hundredths >= 0),
  employer_name_snapshot TEXT,
  employer_code_snapshot TEXT,
  workplace_snapshot TEXT,
  job_title_snapshot TEXT,
  job_group_snapshot INTEGER
    CHECK (job_group_snapshot IS NULL OR job_group_snapshot BETWEEN 1 AND 20),
  source_page TEXT,
  review_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW'
    CHECK (review_status IN ('NEEDS_REVIEW','VERIFIED','REJECTED')),
  created_at TEXT NOT NULL,
  CHECK (period_end >= period_start),
  UNIQUE (evidence_id, source_row_number)
);

CREATE INDEX IF NOT EXISTS idx_case_wage_service_periods_assessment
  ON case_wage_service_periods(assessment_id, period_start);

-- Extend the existing calculation-run model. Each assessment revision can have
-- at most one employer-handbook run and one national-scheme run. A new revision
-- is created for recalculation so previous results remain reproducible.
ALTER TABLE calculation_runs
  ADD COLUMN assessment_id TEXT REFERENCES case_wage_assessments(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_calculation_runs_assessment
  ON calculation_runs(assessment_id, calculation_track, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_calculation_runs_one_track_per_assessment
  ON calculation_runs(assessment_id, calculation_track)
  WHERE assessment_id IS NOT NULL;
