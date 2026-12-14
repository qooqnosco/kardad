-- A group number is only meaningful inside its classification track.
-- The value recorded in the national scheme must not be mistaken for the
-- employer-handbook group with the same integer.
ALTER TABLE case_wage_assessment_periods
  RENAME COLUMN employer_assigned_group TO recorded_group;
