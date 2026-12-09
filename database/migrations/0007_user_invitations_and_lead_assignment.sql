-- One-time staff invitations. The bearer token itself is never persisted.
CREATE TABLE IF NOT EXISTS user_invitations (
  id TEXT PRIMARY KEY,
  email TEXT,
  mobile TEXT,
  display_name TEXT NOT NULL,
  role_code TEXT NOT NULL CHECK (role_code IN ('EXPERT','REVIEWER')),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  accepted_user_id TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  CHECK (email IS NOT NULL OR mobile IS NOT NULL),
  CHECK (accepted_at IS NULL OR accepted_user_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_invitations_active_email
  ON user_invitations(email)
  WHERE email IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_invitations_active_mobile
  ON user_invitations(mobile)
  WHERE mobile IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_invitations_expiry
  ON user_invitations(expires_at, accepted_at, revoked_at);

-- Exactly one active lead expert can own a case at a time.
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_assignments_single_active_lead
  ON case_assignments(case_id)
  WHERE assignment_role = 'LEAD_EXPERT' AND revoked_at IS NULL;
