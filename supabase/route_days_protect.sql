-- Protects route_days (per-job prices) from being blanked. Replaces route_days.sql's policies and adds one trigger.
-- Tested in a scratch Postgres (PGlite), twice, including the halving attempt. Run in the Supabase SQL editor. Safe to re-run.
-- Needs route_days.sql first. Deletes nothing. The extension (1.6+) already skips empty days; this makes the database enforce it too.
-- 1. A day must have at least one job, on insert and on update. (Days with no jobs simply have no row.)
DROP POLICY IF EXISTS "route days insert" ON route_days;
DROP POLICY IF EXISTS "route days update" ON route_days;
CREATE POLICY "route days insert" ON route_days FOR INSERT
  WITH CHECK (jsonb_typeof(jobs) = 'array' AND jsonb_array_length(jobs) > 0);
CREATE POLICY "route days update" ON route_days FOR UPDATE USING (true)
  WITH CHECK (jsonb_typeof(jobs) = 'array' AND jsonb_array_length(jobs) > 0);
-- 2. route_days_peak remembers the most jobs ever accepted for each day. Once that peak is 6+, a re-sync (insert or update) with
--    fewer than half as many jobs is skipped. Comparing with the peak, not with the saved row, stops the "halve it again and again"
--    bypass (12 -> 6 -> 3 -> 1). Jobs are never removed from a day in normal use: cancelled jobs stay with a status.
--    To reset a peak a fake day inflated: DELETE FROM route_days_peak WHERE day = '...'; (as owner).
CREATE TABLE IF NOT EXISTS route_days_peak (day DATE PRIMARY KEY, peak INT NOT NULL);
ALTER TABLE route_days_peak ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON route_days_peak FROM anon, authenticated;
INSERT INTO route_days_peak (day, peak)
  SELECT day, jsonb_array_length(jobs) FROM route_days WHERE jsonb_typeof(jobs) = 'array'
  ON CONFLICT (day) DO UPDATE SET peak = GREATEST(route_days_peak.peak, EXCLUDED.peak);
CREATE OR REPLACE FUNCTION route_days_keep_jobs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE pk int; n int := CASE WHEN jsonb_typeof(NEW.jobs) = 'array' THEN jsonb_array_length(NEW.jobs) ELSE 0 END;
BEGIN
  SELECT peak INTO pk FROM route_days_peak WHERE day = NEW.day;
  IF pk IS NOT NULL AND pk >= 6 AND n < pk * 0.5 THEN
    IF TG_OP = 'INSERT' THEN RETURN NULL; END IF;  -- skip the insert (and the upsert behind it)
    RETURN OLD;                                     -- skip the change
  END IF;
  INSERT INTO route_days_peak (day, peak) VALUES (NEW.day, n)
    ON CONFLICT (day) DO UPDATE SET peak = GREATEST(route_days_peak.peak, EXCLUDED.peak);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS route_days_keep_jobs ON route_days;
CREATE TRIGGER route_days_keep_jobs BEFORE INSERT OR UPDATE ON route_days
  FOR EACH ROW EXECUTE FUNCTION route_days_keep_jobs();
-- Still open: FOR UPDATE USING (true) means the public key can still rewrite a day with plausible fake jobs.
-- Same strong fix as leaderboard_protect.sql (Edge Function with a shared secret).
-- Note: the stale header of leaderboard_tables.sql says revenue is stripped; since extension 1.2 it is kept (flag B7).
