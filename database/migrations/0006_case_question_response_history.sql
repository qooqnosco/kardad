-- Immutable history for each expert response revision.
CREATE TABLE IF NOT EXISTS case_question_responses (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES case_questions(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES expert_cases(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL CHECK (revision_number >= 1),
  response_text TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (question_id, revision_number)
);

CREATE INDEX IF NOT EXISTS idx_case_question_responses_history
  ON case_question_responses(question_id, revision_number DESC);
CREATE INDEX IF NOT EXISTS idx_case_question_responses_case
  ON case_question_responses(case_id, created_at);
