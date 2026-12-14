-- Employment and service history records require their own review provenance.
ALTER TABLE employment_periods
  ADD COLUMN evidence_reviewed_by TEXT REFERENCES users(id);
ALTER TABLE employment_periods
  ADD COLUMN evidence_reviewed_at TEXT;
ALTER TABLE employment_periods
  ADD COLUMN updated_at TEXT;

-- Old employment review flags have no verifiable reviewer provenance. Re-open
-- them once so an expert must review them against the linked source documents.
UPDATE employment_periods
SET evidence_status = 'NEEDS_REVIEW',
    evidence_reviewed_by = NULL,
    evidence_reviewed_at = NULL
WHERE evidence_status <> 'NEEDS_REVIEW';

-- A single employment period may be supported by more than one verified order,
-- and may be reused by multiple cases/assessments. Keep these links explicit.
CREATE TABLE IF NOT EXISTS employment_period_evidence (
  employment_period_id TEXT NOT NULL REFERENCES employment_periods(id) ON DELETE CASCADE,
  assessment_evidence_id TEXT NOT NULL REFERENCES case_wage_assessment_evidence(id) ON DELETE CASCADE,
  linked_by TEXT NOT NULL REFERENCES users(id),
  linked_at TEXT NOT NULL,
  invalidated_at TEXT,
  PRIMARY KEY (employment_period_id, assessment_evidence_id)
);

CREATE INDEX IF NOT EXISTS idx_employment_period_evidence_source
  ON employment_period_evidence(assessment_evidence_id, employment_period_id);

CREATE INDEX IF NOT EXISTS idx_employment_periods_worker_employer_dates
  ON employment_periods(worker_id, employer_id, start_date, end_date);

-- Enforce non-overlapping service segments at the database boundary too, so a
-- concurrent API request cannot bypass the endpoint's pre-insert overlap check.
CREATE TRIGGER IF NOT EXISTS trg_employment_period_no_overlap_insert
BEFORE INSERT ON employment_periods
WHEN EXISTS (
  SELECT 1 FROM employment_periods existing
  WHERE existing.worker_id = NEW.worker_id
    AND existing.employer_id = NEW.employer_id
    AND (existing.end_date IS NULL OR existing.end_date >= NEW.start_date)
    AND (NEW.end_date IS NULL OR NEW.end_date >= existing.start_date)
)
BEGIN
  SELECT RAISE(ABORT, 'employment_period_overlap');
END;

CREATE TRIGGER IF NOT EXISTS trg_employment_period_no_overlap_update
BEFORE UPDATE OF worker_id, employer_id, start_date, end_date ON employment_periods
WHEN EXISTS (
  SELECT 1 FROM employment_periods existing
  WHERE existing.id <> NEW.id
    AND existing.worker_id = NEW.worker_id
    AND existing.employer_id = NEW.employer_id
    AND (existing.end_date IS NULL OR existing.end_date >= NEW.start_date)
    AND (NEW.end_date IS NULL OR NEW.end_date >= existing.start_date)
)
BEGIN
  SELECT RAISE(ABORT, 'employment_period_overlap');
END;


CREATE TRIGGER IF NOT EXISTS trg_employment_period_review_insert
BEFORE INSERT ON employment_periods
WHEN NEW.evidence_status <> 'NEEDS_REVIEW'
  AND (NEW.evidence_reviewed_by IS NULL OR NEW.evidence_reviewed_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'employment_period_reviewer_required');
END;

CREATE TRIGGER IF NOT EXISTS trg_employment_period_review_update
BEFORE UPDATE OF evidence_status, evidence_reviewed_by, evidence_reviewed_at ON employment_periods
WHEN NEW.evidence_status <> 'NEEDS_REVIEW'
  AND (NEW.evidence_reviewed_by IS NULL OR NEW.evidence_reviewed_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'employment_period_reviewer_required');
END;

CREATE TRIGGER IF NOT EXISTS trg_employment_period_changed_reset_review
AFTER UPDATE OF start_date, end_date, position_title, recorded_job_group,
                contract_reference, notes ON employment_periods
WHEN OLD.start_date IS NOT NEW.start_date
  OR OLD.end_date IS NOT NEW.end_date
  OR OLD.position_title IS NOT NEW.position_title
  OR OLD.recorded_job_group IS NOT NEW.recorded_job_group
  OR OLD.contract_reference IS NOT NEW.contract_reference
  OR OLD.notes IS NOT NEW.notes
BEGIN
  UPDATE employment_periods
  SET evidence_status = 'NEEDS_REVIEW',
      evidence_reviewed_by = NULL,
      evidence_reviewed_at = NULL
  WHERE id = NEW.id AND (
    evidence_status <> 'NEEDS_REVIEW'
    OR evidence_reviewed_by IS NOT NULL
    OR evidence_reviewed_at IS NOT NULL
  );
END;

-- When an order is demoted, only invalidate periods that were explicitly linked
-- to it and have no other currently verified supporting order.
CREATE TRIGGER IF NOT EXISTS trg_case_wage_order_demote_employment_periods
AFTER UPDATE OF review_status ON case_wage_assessment_evidence
WHEN OLD.review_status = 'VERIFIED'
  AND NEW.review_status <> 'VERIFIED'
  AND NEW.evidence_role = 'EMPLOYMENT_ORDER'
BEGIN
  UPDATE employment_periods
  SET evidence_status = 'NEEDS_REVIEW',
      evidence_reviewed_by = NULL,
      evidence_reviewed_at = NULL
  WHERE id IN (
    SELECT employment_period_id
    FROM employment_period_evidence
    WHERE assessment_evidence_id = NEW.id
  )
  AND NOT EXISTS (
    SELECT 1
    FROM employment_period_evidence linked
    JOIN case_wage_assessment_evidence supporting
      ON supporting.id = linked.assessment_evidence_id
    WHERE linked.employment_period_id = employment_periods.id
      AND linked.invalidated_at IS NULL
      AND supporting.review_status = 'VERIFIED'
  );
END;
