-- Add explicit reviewer provenance to structured assessment input rows.
-- A row becomes VERIFIED only after a human review action recorded by the API.

ALTER TABLE case_wage_assessment_periods
  ADD COLUMN reviewed_by TEXT REFERENCES users(id);
ALTER TABLE case_wage_assessment_periods
  ADD COLUMN reviewed_at TEXT;

ALTER TABLE case_wage_pay_periods
  ADD COLUMN reviewed_by TEXT REFERENCES users(id);
ALTER TABLE case_wage_pay_periods
  ADD COLUMN reviewed_at TEXT;

ALTER TABLE case_wage_service_periods
  ADD COLUMN reviewed_by TEXT REFERENCES users(id);
ALTER TABLE case_wage_service_periods
  ADD COLUMN reviewed_at TEXT;

CREATE TRIGGER IF NOT EXISTS trg_wage_assessment_period_review_insert
BEFORE INSERT ON case_wage_assessment_periods
WHEN NEW.review_status <> 'NEEDS_REVIEW'
  AND (NEW.reviewed_by IS NULL OR NEW.reviewed_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'reviewer_required_for_reviewed_period');
END;

CREATE TRIGGER IF NOT EXISTS trg_wage_assessment_period_review_update
BEFORE UPDATE OF review_status, reviewed_by, reviewed_at ON case_wage_assessment_periods
WHEN NEW.review_status <> 'NEEDS_REVIEW'
  AND (NEW.reviewed_by IS NULL OR NEW.reviewed_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'reviewer_required_for_reviewed_period');
END;

CREATE TRIGGER IF NOT EXISTS trg_wage_pay_period_review_insert
BEFORE INSERT ON case_wage_pay_periods
WHEN NEW.review_status <> 'NEEDS_REVIEW'
  AND (NEW.reviewed_by IS NULL OR NEW.reviewed_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'reviewer_required_for_reviewed_pay_period');
END;

CREATE TRIGGER IF NOT EXISTS trg_wage_pay_period_review_update
BEFORE UPDATE OF review_status, reviewed_by, reviewed_at ON case_wage_pay_periods
WHEN NEW.review_status <> 'NEEDS_REVIEW'
  AND (NEW.reviewed_by IS NULL OR NEW.reviewed_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'reviewer_required_for_reviewed_pay_period');
END;

CREATE TRIGGER IF NOT EXISTS trg_wage_service_period_review_insert
BEFORE INSERT ON case_wage_service_periods
WHEN NEW.review_status <> 'NEEDS_REVIEW'
  AND (NEW.reviewed_by IS NULL OR NEW.reviewed_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'reviewer_required_for_reviewed_service_period');
END;

CREATE TRIGGER IF NOT EXISTS trg_wage_service_period_review_update
BEFORE UPDATE OF review_status, reviewed_by, reviewed_at ON case_wage_service_periods
WHEN NEW.review_status <> 'NEEDS_REVIEW'
  AND (NEW.reviewed_by IS NULL OR NEW.reviewed_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'reviewer_required_for_reviewed_service_period');
END;
