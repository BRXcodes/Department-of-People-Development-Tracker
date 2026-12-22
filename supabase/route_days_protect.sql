-- Protects route_days (per-job prices) from being blanked. Replaces route_days.sql's policies and adds one trigger.
-- NOT RUN YET: review, test on a copy of the database, then run in the Supabase SQL editor. Safe to re-run.
-- Deletes nothing. The extension (1.6+) already skips empty days; this makes the database enforce it too.
-- 1. A day must have at least one job, on insert and on update. (Days with no jobs simply have no row.)
DROP POLICY IF EXISTS "route days insert" ON route_days;
DROP POLICY IF EXISTS "route days update" ON route_days;
CREATE POLICY "route days insert" ON route_days FOR INSERT
  WITH CHECK (jsonb_typeof(jobs) = 'array' AND jsonb_array_length(jobs) > 0);
CREATE POLICY "route days update" ON route_days FOR UPDATE USING (true)
  WITH CHECK (jsonb_typeof(jobs) = 'array' AND jsonb_array_length(jobs) > 0);
-- 2. A saved day with 6+ jobs keeps its jobs when a re-sync arrives with fewer than half as many
--    (a logged-out or partial answer). Jobs are never removed from a day in normal use: cancelled jobs stay with a status.
CREATE OR REPLACE FUNCTION route_days_keep_jobs() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF jsonb_typeof(OLD.jobs) = 'array' AND jsonb_array_length(OLD.jobs) >= 6
     AND jsonb_array_length(NEW.jobs) < jsonb_array_length(OLD.jobs) * 0.5 THEN
    RETURN OLD; -- skip the change
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS route_days_keep_jobs ON route_days;
CREATE TRIGGER route_days_keep_jobs BEFORE UPDATE ON route_days
  FOR EACH ROW EXECUTE FUNCTION route_days_keep_jobs();
-- Still open: FOR UPDATE USING (true) means the public key can still rewrite a day with plausible fake jobs.
-- Same strong fix as leaderboard_protect.sql (Edge Function with a shared secret).
-- Note: the stale header of leaderboard_tables.sql says revenue is stripped; since extension 1.2 it is kept (flag B7).
