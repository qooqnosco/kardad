-- A structured row cannot remain verified after its source document is
-- demoted or rejected. Re-review of the source document does not automatically
-- re-verify derived rows; a human must review them again.
UPDATE case_wage_pay_periods
SET review_status = 'NEEDS_REVIEW', reviewed_by = NULL, reviewed_at = NULL
WHERE review_status <> 'NEEDS_REVIEW'
  AND evidence_id IN (
    SELECT id FROM case_wage_assessment_evidence WHERE review_status <> 'VERIFIED'
  );

UPDATE case_wage_service_periods
SET review_status = 'NEEDS_REVIEW', reviewed_by = NULL, reviewed_at = NULL
WHERE review_status <> 'NEEDS_REVIEW'
  AND evidence_id IN (
    SELECT id FROM case_wage_assessment_evidence WHERE review_status <> 'VERIFIED'
  );

CREATE TRIGGER IF NOT EXISTS trg_case_wage_evidence_demote_pay_rows
AFTER UPDATE OF review_status ON case_wage_assessment_evidence
WHEN OLD.review_status = 'VERIFIED' AND NEW.review_status <> 'VERIFIED'
BEGIN
  UPDATE case_wage_pay_periods
  SET review_status = 'NEEDS_REVIEW', reviewed_by = NULL, reviewed_at = NULL
  WHERE evidence_id = NEW.id AND review_status <> 'NEEDS_REVIEW';
END;

CREATE TRIGGER IF NOT EXISTS trg_case_wage_evidence_demote_service_rows
AFTER UPDATE OF review_status ON case_wage_assessment_evidence
WHEN OLD.review_status = 'VERIFIED' AND NEW.review_status <> 'VERIFIED'
BEGIN
  UPDATE case_wage_service_periods
  SET review_status = 'NEEDS_REVIEW', reviewed_by = NULL, reviewed_at = NULL
  WHERE evidence_id = NEW.id AND review_status <> 'NEEDS_REVIEW';
END;
