-- Manual jobs added by experts/admins to extend the national Jobs Bank (Instruction 75042)
CREATE TABLE IF NOT EXISTS custom_jobs_bank (
  id TEXT PRIMARY KEY,
  sector_id TEXT NOT NULL,
  sector_name TEXT NOT NULL,
  row_number INTEGER NOT NULL CHECK (row_number >= 1),
  title TEXT NOT NULL,
  job_group INTEGER NOT NULL CHECK (job_group >= 1 AND job_group <= 20),
  qualifications_json TEXT NOT NULL,
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_custom_jobs_bank_sector
  ON custom_jobs_bank (sector_id, row_number);

CREATE INDEX IF NOT EXISTS idx_custom_jobs_bank_created_at
  ON custom_jobs_bank (created_at DESC);
