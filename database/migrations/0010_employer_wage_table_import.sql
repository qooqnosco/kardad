-- Employer-specific wage tables are immutable, year-effective inputs to calculations.
-- Monetary amounts are stored as integer hundredths of a Rial (Rial × 100), never REAL/FLOAT.
CREATE UNIQUE INDEX IF NOT EXISTS idx_employers_legal_name_ci
  ON employers(lower(trim(legal_name)));

CREATE TABLE IF NOT EXISTS employer_handbook_imports (
  id TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL REFERENCES employers(id),
  imported_by TEXT NOT NULL REFERENCES users(id),
  original_filename TEXT NOT NULL,
  checksum_sha256 TEXT NOT NULL CHECK (length(checksum_sha256) = 64),
  sheets_count INTEGER NOT NULL CHECK (sheets_count > 0),
  imported_at TEXT NOT NULL,
  UNIQUE (employer_id, checksum_sha256)
);
CREATE INDEX IF NOT EXISTS idx_employer_imports_employer_date
  ON employer_handbook_imports(employer_id, imported_at);

CREATE TABLE IF NOT EXISTS employer_wage_tables (
  id TEXT PRIMARY KEY,
  handbook_version_id TEXT NOT NULL UNIQUE REFERENCES handbook_versions(id),
  import_id TEXT NOT NULL REFERENCES employer_handbook_imports(id),
  source_sheet_name TEXT NOT NULL,
  currency_code TEXT NOT NULL DEFAULT 'IRR' CHECK (currency_code = 'IRR'),
  amount_unit TEXT NOT NULL DEFAULT 'RIAL_PER_DAY' CHECK (amount_unit = 'RIAL_PER_DAY'),
  multiplier_decimal TEXT,
  base_salary_rial_hundredths INTEGER CHECK (base_salary_rial_hundredths IS NULL OR base_salary_rial_hundredths >= 0),
  amount_scale INTEGER NOT NULL DEFAULT 100 CHECK (amount_scale = 100),
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64),
  review_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW'
    CHECK (review_status IN ('NEEDS_REVIEW','VERIFIED','REJECTED')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS employer_wage_table_rows (
  id TEXT PRIMARY KEY,
  wage_table_id TEXT NOT NULL REFERENCES employer_wage_tables(id) ON DELETE CASCADE,
  source_row_number INTEGER NOT NULL CHECK (source_row_number > 0),
  job_group INTEGER NOT NULL CHECK (job_group > 0),
  base_seniority_rate_hundredths INTEGER CHECK (base_seniority_rate_hundredths IS NULL OR base_seniority_rate_hundredths >= 0),
  job_wage_rial_hundredths INTEGER NOT NULL CHECK (job_wage_rial_hundredths > 0),
  seniority_points INTEGER CHECK (seniority_points IS NULL OR seniority_points >= 0),
  row_multiplier_decimal TEXT,
  row_base_salary_rial_hundredths INTEGER CHECK (row_base_salary_rial_hundredths IS NULL OR row_base_salary_rial_hundredths >= 0),
  UNIQUE (wage_table_id, job_group)
);
CREATE INDEX IF NOT EXISTS idx_employer_wage_rows_group
  ON employer_wage_table_rows(wage_table_id, job_group);
