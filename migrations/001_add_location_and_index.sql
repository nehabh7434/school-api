-- Migration: add and enforce spatial location column + index
-- 1) Ensure location column exists (nullable for safe backfill on existing rows)
ALTER TABLE schools
  ADD COLUMN IF NOT EXISTS location POINT NULL;

-- 2) Backfill location from existing coordinates
UPDATE schools
SET location = POINT(longitude, latitude)
WHERE location IS NULL
  AND latitude IS NOT NULL
  AND longitude IS NOT NULL;

-- 3) Enforce NOT NULL required by SPATIAL indexes
ALTER TABLE schools
  MODIFY COLUMN location POINT NOT NULL;

-- 4) Create spatial index
CREATE SPATIAL INDEX idx_schools_location ON schools (location);

-- Optional: add latitude/longitude indexes for bounding box filtering
CREATE INDEX idx_schools_lat ON schools (latitude);
CREATE INDEX idx_schools_lon ON schools (longitude);
