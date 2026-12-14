-- Payslip amounts are ambiguous without an explicit unit basis.
-- Store the basis per wage component; gross and net remain period totals.
ALTER TABLE case_wage_pay_periods
  ADD COLUMN job_wage_basis TEXT
    CHECK (job_wage_basis IS NULL OR job_wage_basis IN ('DAILY_RATE','PERIOD_TOTAL'));

ALTER TABLE case_wage_pay_periods
  ADD COLUMN seniority_wage_basis TEXT
    CHECK (seniority_wage_basis IS NULL OR seniority_wage_basis IN ('DAILY_RATE','PERIOD_TOTAL'));

ALTER TABLE case_wage_pay_periods
  ADD COLUMN base_wage_basis TEXT
    CHECK (base_wage_basis IS NULL OR base_wage_basis IN ('DAILY_RATE','PERIOD_TOTAL'));

CREATE TRIGGER IF NOT EXISTS trg_case_wage_pay_basis_insert
BEFORE INSERT ON case_wage_pay_periods
WHEN
  (NEW.job_wage_rial_hundredths IS NOT NULL AND NEW.job_wage_basis IS NULL)
  OR (NEW.job_wage_rial_hundredths IS NULL AND NEW.job_wage_basis IS NOT NULL)
  OR (NEW.seniority_wage_rial_hundredths IS NOT NULL AND NEW.seniority_wage_basis IS NULL)
  OR (NEW.seniority_wage_rial_hundredths IS NULL AND NEW.seniority_wage_basis IS NOT NULL)
  OR (NEW.base_wage_rial_hundredths IS NOT NULL AND NEW.base_wage_basis IS NULL)
  OR (NEW.base_wage_rial_hundredths IS NULL AND NEW.base_wage_basis IS NOT NULL)
  OR (NEW.base_wage_basis = 'PERIOD_TOTAL' AND COALESCE(NEW.paid_days, 0) <= 0)
BEGIN
  SELECT RAISE(ABORT, 'wage_component_basis_required');
END;

CREATE TRIGGER IF NOT EXISTS trg_case_wage_pay_basis_update
BEFORE UPDATE OF paid_days, job_wage_rial_hundredths, job_wage_basis,
  seniority_wage_rial_hundredths, seniority_wage_basis,
  base_wage_rial_hundredths, base_wage_basis
ON case_wage_pay_periods
WHEN
  (NEW.job_wage_rial_hundredths IS NOT NULL AND NEW.job_wage_basis IS NULL)
  OR (NEW.job_wage_rial_hundredths IS NULL AND NEW.job_wage_basis IS NOT NULL)
  OR (NEW.seniority_wage_rial_hundredths IS NOT NULL AND NEW.seniority_wage_basis IS NULL)
  OR (NEW.seniority_wage_rial_hundredths IS NULL AND NEW.seniority_wage_basis IS NOT NULL)
  OR (NEW.base_wage_rial_hundredths IS NOT NULL AND NEW.base_wage_basis IS NULL)
  OR (NEW.base_wage_rial_hundredths IS NULL AND NEW.base_wage_basis IS NOT NULL)
  OR (NEW.base_wage_basis = 'PERIOD_TOTAL' AND COALESCE(NEW.paid_days, 0) <= 0)
BEGIN
  SELECT RAISE(ABORT, 'wage_component_basis_required');
END;
