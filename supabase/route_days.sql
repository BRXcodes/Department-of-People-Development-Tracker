-- Per-job clipboard prices for the Leaderboard price-point chart, written by the
-- "Team Manager Sync" extension (1.3+) from ops.1800gotjunk.com routes. Run in the Supabase SQL editor.
--
-- One row per day. jobs = [{ p: clipboard price before discounts, t: type, rt: raw type,
-- s: status, c: [{ id, n: crew member name }] }]. No customer names, phones or addresses.
CREATE TABLE IF NOT EXISTS route_days (
  day DATE PRIMARY KEY,
  jobs JSONB NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE route_days ENABLE ROW LEVEL SECURITY;

-- The public key can read days and add or replace a day (the extension re-syncs recent days).
-- No deletes.
DROP POLICY IF EXISTS "route days read" ON route_days;
DROP POLICY IF EXISTS "route days insert" ON route_days;
DROP POLICY IF EXISTS "route days update" ON route_days;
CREATE POLICY "route days read" ON route_days FOR SELECT USING (true);
CREATE POLICY "route days insert" ON route_days FOR INSERT WITH CHECK (jsonb_typeof(jobs) = 'array');
CREATE POLICY "route days update" ON route_days FOR UPDATE USING (true) WITH CHECK (jsonb_typeof(jobs) = 'array');
