-- Day Planner: one saved plan per day (teams by zone + crew). Run in the Supabase SQL editor.
-- plan = { v: 2, routes: [{ id, zone: 'SLC'|'OG'|'PC'|'UC', trucks: 1|2, crew: [<person key = lowercased SLC name>] }] }
-- Team names (SLC1, SLC2, OG1...) come from the order of the teams in each zone.
-- version goes up on every save; the app only saves over the version it loaded, so two people
-- editing the same day get a "changed by someone else" notice instead of losing work.
CREATE TABLE IF NOT EXISTS day_plans (
  day DATE PRIMARY KEY,
  plan JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE day_plans ENABLE ROW LEVEL SECURITY;

-- Read, add and change plans. No deletes.
DROP POLICY IF EXISTS "day plans read" ON day_plans;
DROP POLICY IF EXISTS "day plans insert" ON day_plans;
DROP POLICY IF EXISTS "day plans update" ON day_plans;
CREATE POLICY "day plans read" ON day_plans FOR SELECT USING (true);
CREATE POLICY "day plans insert" ON day_plans FOR INSERT WITH CHECK (jsonb_typeof(plan -> 'routes') = 'array');
CREATE POLICY "day plans update" ON day_plans FOR UPDATE USING (true) WITH CHECK (jsonb_typeof(plan -> 'routes') = 'array');
