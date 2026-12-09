-- Explicit case-level access. A user sees a case only when assigned,
-- unless the user has the SYSTEM_ADMIN role.
CREATE TABLE IF NOT EXISTS case_assignments (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES expert_cases(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_role TEXT NOT NULL CHECK (assignment_role IN ('LEAD_EXPERT','CONTRIBUTOR','REVIEWER')),
  assigned_by TEXT NOT NULL REFERENCES users(id),
  assigned_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_assignments_unique_active
  ON case_assignments(case_id, user_id, assignment_role) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_case_assignments_user_active
  ON case_assignments(user_id, revoked_at, case_id);
CREATE INDEX IF NOT EXISTS idx_case_assignments_case_active
  ON case_assignments(case_id, revoked_at, assignment_role);
