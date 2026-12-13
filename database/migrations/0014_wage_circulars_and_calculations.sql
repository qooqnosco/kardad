-- Custom / extended annual Supreme Labor Council circulars (e.g., 1405+ or authorized overrides)
-- and server-persisted wage / retroactive differential calculations with optional linkage to expert_cases.

CREATE TABLE IF NOT EXISTS wage_circular_years (
  year INTEGER PRIMARY KEY CHECK (year >= 1350 AND year <= 1500),
  pct REAL NOT NULL CHECK (pct >= 0 AND pct <= 5),
  fixed_amount REAL NOT NULL CHECK (fixed_amount >= 0),
  min_wage REAL NOT NULL CHECK (min_wage >= 0),
  base_sen_g1 REAL NOT NULL CHECK (base_sen_g1 >= 0),
  step_1_11 REAL NOT NULL CHECK (step_1_11 >= 0),
  step_12_20 REAL NOT NULL CHECK (step_12_20 >= 0),
  h1_fixed REAL,
  h1_base_sen_g1 REAL,
  h1_min_wage REAL,
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_wage_calculations (
  id TEXT PRIMARY KEY,
  calc_type TEXT NOT NULL CHECK (calc_type IN ('BASE_WAGE', 'RETROACTIVE_DIFF')),
  title TEXT NOT NULL,
  worker_name TEXT,
  case_id TEXT,
  case_number_snapshot TEXT,
  employer_name TEXT,
  job_title TEXT,
  job_group INTEGER CHECK (job_group IS NULL OR (job_group >= 1 AND job_group <= 20)),
  calc_year INTEGER,
  start_year INTEGER,
  end_year INTEGER,
  summary_daily_rial REAL,
  summary_total_rial REAL,
  payload_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_by_name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (case_id) REFERENCES expert_cases(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_saved_wage_calculations_case
  ON saved_wage_calculations (case_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_saved_wage_calculations_created
  ON saved_wage_calculations (created_at DESC);
