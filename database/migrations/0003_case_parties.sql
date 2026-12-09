-- Keep legal case parties distinct from worker and employer records.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS case_parties (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES expert_cases(id),
  party_type TEXT NOT NULL CHECK (party_type IN ('PERSON','ORGANIZATION')),
  party_role TEXT NOT NULL CHECK (party_role IN ('CLAIMANT','RESPONDENT','THIRD_PARTY','OTHER')),
  display_name TEXT NOT NULL,
  national_id_encrypted TEXT,
  worker_id TEXT REFERENCES workers(id),
  employer_id TEXT REFERENCES employers(id),
  created_at TEXT NOT NULL,
  CHECK (
    (party_type = 'PERSON' AND employer_id IS NULL)
    OR
    (party_type = 'ORGANIZATION' AND worker_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_case_parties_case ON case_parties(case_id, party_role);
