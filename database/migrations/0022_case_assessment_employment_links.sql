-- Employment-history rows are shared by worker/employer, but their use and
-- visibility must be scoped to the wage assessment/case that references them.
CREATE TABLE IF NOT EXISTS case_assessment_employment_periods (
  assessment_id TEXT NOT NULL REFERENCES case_wage_assessments(id) ON DELETE CASCADE,
  employment_period_id TEXT NOT NULL REFERENCES employment_periods(id) ON DELETE CASCADE,
  linked_by TEXT REFERENCES users(id),
  linked_at TEXT NOT NULL,
  PRIMARY KEY (assessment_id, employment_period_id)
);

CREATE INDEX IF NOT EXISTS idx_case_assessment_employment_periods_period
  ON case_assessment_employment_periods(employment_period_id, assessment_id);

-- Backfill all previously referenced employment periods into their own
-- assessment scope before the API begins enforcing scoped visibility.
INSERT OR IGNORE INTO case_assessment_employment_periods
  (assessment_id, employment_period_id, linked_by, linked_at)
SELECT DISTINCT assessment_id, employment_period_id, NULL, CURRENT_TIMESTAMP
FROM case_wage_assessment_periods
WHERE employment_period_id IS NOT NULL;

INSERT OR IGNORE INTO case_assessment_employment_periods
  (assessment_id, employment_period_id, linked_by, linked_at)
SELECT DISTINCT assessment_id, employment_period_id, NULL, CURRENT_TIMESTAMP
FROM case_wage_service_periods
WHERE employment_period_id IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS trg_case_assessment_employment_period_owner_insert
BEFORE INSERT ON case_assessment_employment_periods
WHEN NOT EXISTS (
  SELECT 1
  FROM case_wage_assessments a
  JOIN employment_periods ep
    ON ep.id = NEW.employment_period_id
   AND ep.worker_id = a.worker_id
   AND ep.employer_id = a.employer_id
  WHERE a.id = NEW.assessment_id
)
BEGIN
  SELECT RAISE(ABORT, 'assessment_employment_period_owner_mismatch');
END;

CREATE TRIGGER IF NOT EXISTS trg_case_assessment_employment_period_owner_update
BEFORE UPDATE OF assessment_id, employment_period_id ON case_assessment_employment_periods
WHEN NOT EXISTS (
  SELECT 1
  FROM case_wage_assessments a
  JOIN employment_periods ep
    ON ep.id = NEW.employment_period_id
   AND ep.worker_id = a.worker_id
   AND ep.employer_id = a.employer_id
  WHERE a.id = NEW.assessment_id
)
BEGIN
  SELECT RAISE(ABORT, 'assessment_employment_period_owner_mismatch');
END;

-- Verification itself must not bless an overlapping legacy employment row.
CREATE TRIGGER IF NOT EXISTS trg_employment_period_no_overlap_verified
BEFORE UPDATE OF evidence_status ON employment_periods
WHEN NEW.evidence_status = 'VERIFIED'
  AND EXISTS (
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

-- Refresh the original triggers to track timestamps and support both orders
-- and contracts as primary evidence for an employment interval.
DROP TRIGGER IF EXISTS trg_employment_period_changed_reset_review;
CREATE TRIGGER trg_employment_period_changed_reset_review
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
      evidence_reviewed_at = NULL,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = NEW.id AND (
    evidence_status <> 'NEEDS_REVIEW'
    OR evidence_reviewed_by IS NOT NULL
    OR evidence_reviewed_at IS NOT NULL
  );
END;

DROP TRIGGER IF EXISTS trg_case_wage_order_demote_employment_periods;
CREATE TRIGGER trg_case_wage_order_demote_employment_periods
AFTER UPDATE OF review_status ON case_wage_assessment_evidence
WHEN OLD.review_status = 'VERIFIED'
  AND NEW.review_status <> 'VERIFIED'
  AND NEW.evidence_role IN ('EMPLOYMENT_ORDER', 'CONTRACT')
BEGIN
  UPDATE employment_periods
  SET evidence_status = 'NEEDS_REVIEW',
      evidence_reviewed_by = NULL,
      evidence_reviewed_at = NULL,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id IN (
    SELECT employment_period_id
    FROM employment_period_evidence
    WHERE assessment_evidence_id = NEW.id
      AND invalidated_at IS NULL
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
