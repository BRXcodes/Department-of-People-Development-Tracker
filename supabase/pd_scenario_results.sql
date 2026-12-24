-- How each scenario went. Safe to run again. Additive only. The planner works without it (it hides the
-- "How did it go?" buttons and falls back to the PD board check-off).
CREATE TABLE IF NOT EXISTS scenario_results (
  schedule_id TEXT PRIMARY KEY,          -- scenario_schedule.id
  outcome TEXT NOT NULL CHECK (outcome IN ('closed', 'better', 'stuck', 'no_show')),
  note TEXT CHECK (note IS NULL OR length(note) <= 500),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE scenario_results ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "scenario_results read" ON scenario_results;
DROP POLICY IF EXISTS "scenario_results insert" ON scenario_results;
DROP POLICY IF EXISTS "scenario_results update" ON scenario_results;
DROP POLICY IF EXISTS "scenario_results delete" ON scenario_results;
-- Same trust level as scenario_schedule (managers use the shared anon key). No delete: change the choice instead,
-- except that removing a scheduled item also removes its result.
CREATE POLICY "scenario_results read" ON scenario_results FOR SELECT USING (true);
CREATE POLICY "scenario_results insert" ON scenario_results FOR INSERT WITH CHECK (true);
CREATE POLICY "scenario_results update" ON scenario_results FOR UPDATE USING (true) WITH CHECK (true);
CREATE POLICY "scenario_results delete" ON scenario_results FOR DELETE USING (true);
