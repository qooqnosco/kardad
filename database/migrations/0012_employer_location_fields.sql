-- Add province and city to employer profiles for search and filtering.
ALTER TABLE employers ADD COLUMN province TEXT;
ALTER TABLE employers ADD COLUMN city TEXT;

CREATE INDEX IF NOT EXISTS idx_employers_province_city
  ON employers(province, city);
CREATE INDEX IF NOT EXISTS idx_employers_registration_number
  ON employers(registration_number);
