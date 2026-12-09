-- Short-lived, single-use login challenges prevent replay of password proofs.
CREATE TABLE IF NOT EXISTS auth_login_challenges (
  id TEXT PRIMARY KEY,
  identifier_hash TEXT NOT NULL,
  user_id TEXT,
  nonce TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_login_challenges_identifier
  ON auth_login_challenges(identifier_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_auth_login_challenges_expiry
  ON auth_login_challenges(expires_at);
