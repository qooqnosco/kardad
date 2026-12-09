-- Kardad initial schema for Cloudflare D1 / SQLite.
-- Apply with foreign_keys enabled. All timestamps are ISO-8601 UTC strings.
-- Monetary values are INTEGER in a documented minor unit; never REAL/FLOAT.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  mobile TEXT UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','SUSPENDED','DISABLED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (email IS NOT NULL OR mobile IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title_fa TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL REFERENCES users(id),
  role_id TEXT NOT NULL REFERENCES roles(id),
  granted_at TEXT NOT NULL,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS employers (
  id TEXT PRIMARY KEY,
  legal_name TEXT NOT NULL,
  national_id TEXT,
  registration_number TEXT,
  employer_type TEXT,
  address TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE','UNDER_REVIEW')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_employers_national_id ON employers(national_id);

-- One logical catalog per employer; revisions live in handbook_versions.
CREATE TABLE IF NOT EXISTS employer_job_catalogs (
  id TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL UNIQUE REFERENCES employers(id),
  created_at TEXT NOT NULL,
  created_by TEXT REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS handbook_versions (
  id TEXT PRIMARY KEY,
  catalog_id TEXT NOT NULL REFERENCES employer_job_catalogs(id),
  version_label TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  source_document_id TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','UNDER_REVIEW','APPROVED','RETIRED')),
  approved_at TEXT,
  approved_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (catalog_id, version_label),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CHECK (status <> 'APPROVED' OR approved_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_handbook_versions_effective ON handbook_versions(catalog_id, effective_from, effective_to);

CREATE TABLE IF NOT EXISTS handbook_jobs (
  id TEXT PRIMARY KEY,
  handbook_version_id TEXT NOT NULL REFERENCES handbook_versions(id),
  job_code TEXT,
  job_title TEXT NOT NULL,
  job_group INTEGER,
  duties TEXT,
  source_page TEXT,
  review_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW' CHECK (review_status IN ('NEEDS_REVIEW','VERIFIED','REJECTED')),
  created_at TEXT NOT NULL,
  UNIQUE (handbook_version_id, job_code)
);
CREATE INDEX IF NOT EXISTS idx_handbook_jobs_title ON handbook_jobs(job_title);

CREATE TABLE IF NOT EXISTS workers (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  national_id_encrypted TEXT,
  birth_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS employment_periods (
  id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL REFERENCES workers(id),
  employer_id TEXT NOT NULL REFERENCES employers(id),
  start_date TEXT NOT NULL,
  end_date TEXT,
  position_title TEXT,
  recorded_job_group INTEGER,
  contract_reference TEXT,
  evidence_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW' CHECK (evidence_status IN ('NEEDS_REVIEW','VERIFIED','REJECTED')),
  notes TEXT,
  created_at TEXT NOT NULL,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_employment_worker_dates ON employment_periods(worker_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_employment_employer_dates ON employment_periods(employer_id, start_date, end_date);

CREATE TABLE IF NOT EXISTS expert_cases (
  id TEXT PRIMARY KEY,
  case_number TEXT NOT NULL,
  authority_name TEXT NOT NULL,
  authority_branch TEXT,
  employer_id TEXT REFERENCES employers(id),
  case_subject TEXT,
  appointment_date TEXT,
  received_at TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','WAITING_FOR_DOCUMENTS','UNDER_REVIEW','FINALIZED','CLOSED')),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cases_number ON expert_cases(case_number);
CREATE INDEX IF NOT EXISTS idx_cases_status_due ON expert_cases(status, due_date);

CREATE TABLE IF NOT EXISTS case_workers (
  case_id TEXT NOT NULL REFERENCES expert_cases(id),
  worker_id TEXT NOT NULL REFERENCES workers(id),
  party_role TEXT NOT NULL DEFAULT 'CLAIMANT' CHECK (party_role IN ('CLAIMANT','OTHER')),
  PRIMARY KEY (case_id, worker_id)
);

CREATE TABLE IF NOT EXISTS case_questions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES expert_cases(id),
  question_text TEXT NOT NULL,
  response_text TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ANSWERED','NOT_APPLICABLE')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_case_questions_case ON case_questions(case_id, sort_order);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  case_id TEXT REFERENCES expert_cases(id),
  employer_id TEXT REFERENCES employers(id),
  worker_id TEXT REFERENCES workers(id),
  document_type TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  checksum_sha256 TEXT,
  uploaded_by TEXT REFERENCES users(id),
  uploaded_at TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW' CHECK (review_status IN ('NEEDS_REVIEW','VERIFIED','REJECTED'))
);
CREATE INDEX IF NOT EXISTS idx_documents_case ON documents(case_id);

CREATE TABLE IF NOT EXISTS wage_sources (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL CHECK (source_type IN ('GENERAL_WAGE_TABLE','SENIORITY_BASE','NATIONAL_SCHEME','OTHER')),
  title TEXT NOT NULL,
  issuing_authority TEXT,
  reference_number TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wage_source_versions (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES wage_sources(id),
  version_label TEXT NOT NULL,
  published_at TEXT,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  source_document_id TEXT REFERENCES documents(id),
  data_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW' CHECK (data_status IN ('NEEDS_REVIEW','VERIFIED','REJECTED')),
  verified_by TEXT REFERENCES users(id),
  verified_at TEXT,
  structured_data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (source_id, version_label),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CHECK (data_status <> 'VERIFIED' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_wage_versions_effective ON wage_source_versions(source_id, effective_from, effective_to);

CREATE TABLE IF NOT EXISTS calculation_runs (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES expert_cases(id),
  worker_id TEXT NOT NULL REFERENCES workers(id),
  calculation_track TEXT NOT NULL CHECK (calculation_track IN ('EMPLOYER_HANDBOOK','NATIONAL_SCHEME')),
  handbook_version_id TEXT REFERENCES handbook_versions(id),
  national_scheme_version_id TEXT REFERENCES wage_source_versions(id),
  algorithm_version TEXT NOT NULL,
  input_snapshot_json TEXT NOT NULL,
  rules_snapshot_json TEXT NOT NULL,
  result_snapshot_json TEXT,
  currency_code TEXT NOT NULL DEFAULT 'IRR',
  amount_unit TEXT NOT NULL DEFAULT 'RIAL',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','NEEDS_REVIEW','COMPLETED','FINALIZED','FAILED')),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  finalized_at TEXT,
  CHECK (
    (calculation_track = 'EMPLOYER_HANDBOOK' AND handbook_version_id IS NOT NULL AND national_scheme_version_id IS NULL)
    OR
    (calculation_track = 'NATIONAL_SCHEME' AND national_scheme_version_id IS NOT NULL AND handbook_version_id IS NULL)
  ),
  CHECK (status <> 'FINALIZED' OR (finalized_at IS NOT NULL AND result_snapshot_json IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_calculation_runs_case ON calculation_runs(case_id, created_at);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  change_summary_json TEXT,
  request_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_events(entity_type, entity_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_events(actor_user_id, created_at);

-- Seed only the minimum role vocabulary; no demo user or fabricated business data.
INSERT OR IGNORE INTO roles (id, code, title_fa) VALUES
  ('role-admin', 'SYSTEM_ADMIN', 'مدیر سامانه'),
  ('role-expert', 'EXPERT', 'کارشناس'),
  ('role-reviewer', 'REVIEWER', 'بازبین');
