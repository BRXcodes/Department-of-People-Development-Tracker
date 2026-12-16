-- One leaderboard snapshot per (period, date). Run once in the Supabase SQL editor.
-- Safe to re-run.
--
-- Why: every sync added new rows, so the same month was stored 5-7 times. Now a sync for a
-- month that's already saved replaces it. Works with every version of the extension, because
-- the database does the replacing (no extension update needed).

-- 1. Remove existing duplicates, keeping the newest copy of each (period, period_date).
DELETE FROM leaderboard_snapshots s
USING leaderboard_snapshots newer
WHERE s.period = newer.period
  AND s.period_date = newer.period_date
  AND (newer.captured_at > s.captured_at OR (newer.captured_at = s.captured_at AND newer.id > s.id));

-- 2. Before a new snapshot is saved, drop the older one for the same period and date.
--    SECURITY DEFINER lets this run even though the public key can't delete snapshots.
CREATE OR REPLACE FUNCTION leaderboard_snapshots_replace() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM leaderboard_snapshots WHERE period = NEW.period AND period_date = NEW.period_date;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS leaderboard_snapshots_replace ON leaderboard_snapshots;
CREATE TRIGGER leaderboard_snapshots_replace
  BEFORE INSERT ON leaderboard_snapshots
  FOR EACH ROW EXECUTE FUNCTION leaderboard_snapshots_replace();

-- 3. Guarantee it from now on.
CREATE UNIQUE INDEX IF NOT EXISTS leaderboard_snapshots_one_per_date
  ON leaderboard_snapshots (period, period_date);

-- Check: every (period, period_date) should show 1.
-- SELECT period, period_date, count(*) FROM leaderboard_snapshots GROUP BY 1, 2 ORDER BY 2 DESC;
