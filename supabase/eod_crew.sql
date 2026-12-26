-- Who is in which truck each day (End of Day accountability). Run once in the Supabase SQL editor. Safe to re-run.
-- One row per truck per day. Managers set it from the End of Day page; everyone can read it.
-- The app only offers the picker to managers (same model as eod_status_updates).
CREATE TABLE IF NOT EXISTS eod_crew (
  day DATE NOT NULL,
  truck_id TEXT NOT NULL,
  truck_name TEXT NOT NULL,
  people TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(people) <= 4),
  set_by TEXT NOT NULL CHECK (length(trim(set_by)) > 0 AND length(set_by) <= 40),
  set_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (day, truck_id),
  CONSTRAINT eod_crew_day_sane CHECK (day >= DATE '2024-01-01')
);
CREATE INDEX IF NOT EXISTS idx_eod_crew_day ON eod_crew (day DESC);
ALTER TABLE eod_crew ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "eod crew read" ON eod_crew;
DROP POLICY IF EXISTS "eod crew insert" ON eod_crew;
DROP POLICY IF EXISTS "eod crew update" ON eod_crew;
CREATE POLICY "eod crew read" ON eod_crew FOR SELECT USING (true);
CREATE POLICY "eod crew insert" ON eod_crew FOR INSERT WITH CHECK (true);
CREATE POLICY "eod crew update" ON eod_crew FOR UPDATE USING (true) WITH CHECK (true);
-- (no DELETE policy: clearing a truck saves an empty list)
