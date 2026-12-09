-- A staff member may hold only one active assignment role per case.
-- This preserves separation between expert work and independent review.
CREATE UNIQUE INDEX IF NOT EXISTS idx_case_assignments_one_active_role_per_user
  ON case_assignments(case_id, user_id)
  WHERE revoked_at IS NULL;
