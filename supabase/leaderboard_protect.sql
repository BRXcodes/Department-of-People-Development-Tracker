-- Protects synced ops data from being blanked by a bad sync or by anyone holding the public key.
-- Tested in a scratch Postgres (PGlite), twice, including the halving attempt. Run in the Supabase SQL editor. Safe to re-run.
-- Additive: adds a peak table, replaces one trigger function and one trigger. Deletes nothing. Needs leaderboard_dedupe.sql first.
--
-- Problem: leaderboard_dedupe.sql made the replace trigger SECURITY DEFINER with no checks, so any
-- insert for an existing (period, period_date) deletes the saved board first, even an empty one.
-- Rule here: the table leaderboard_peak remembers the largest board ever accepted for each (period, date). Once that peak is
-- 5+ people, a board with fewer than half as many is skipped. Comparing with the peak (not with the board saved last) stops
-- the "halve it again and again" bypass (40 -> 20 -> 10 -> ... -> 0). The skipped insert returns 201 with
-- Prefer: return=minimal, which the extension treats as success.
-- (A first-ever row for a date is always accepted, so the empty board saved on the 1st still works.)
-- To reset a peak that a fake board inflated: DELETE FROM leaderboard_peak WHERE period = '...' AND period_date = '...'; (as owner).
CREATE TABLE IF NOT EXISTS leaderboard_peak (
  period TEXT NOT NULL, period_date DATE NOT NULL, peak INT NOT NULL, PRIMARY KEY (period, period_date));
ALTER TABLE leaderboard_peak ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON leaderboard_peak FROM anon, authenticated;
-- Seed from boards already saved (once; re-runs keep the larger value).
INSERT INTO leaderboard_peak (period, period_date, peak)
  SELECT period, period_date, max(jsonb_array_length(entries)) FROM leaderboard_snapshots
  WHERE jsonb_typeof(entries) = 'array' GROUP BY period, period_date
  ON CONFLICT (period, period_date) DO UPDATE SET peak = GREATEST(leaderboard_peak.peak, EXCLUDED.peak);
CREATE OR REPLACE FUNCTION leaderboard_snapshots_replace() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE pk int; n int := CASE WHEN jsonb_typeof(NEW.entries) = 'array' THEN jsonb_array_length(NEW.entries) ELSE 0 END;
BEGIN
  SELECT peak INTO pk FROM leaderboard_peak WHERE period = NEW.period AND period_date = NEW.period_date;
  IF pk IS NOT NULL AND pk >= 5 AND n < pk * 0.5 THEN
    RETURN NULL; -- keep the existing board, silently skip this insert
  END IF;
  INSERT INTO leaderboard_peak (period, period_date, peak) VALUES (NEW.period, NEW.period_date, n)
    ON CONFLICT (period, period_date) DO UPDATE SET peak = GREATEST(leaderboard_peak.peak, EXCLUDED.peak);
  DELETE FROM leaderboard_snapshots WHERE period = NEW.period AND period_date = NEW.period_date;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS leaderboard_snapshots_replace ON leaderboard_snapshots;
CREATE TRIGGER leaderboard_snapshots_replace
  BEFORE INSERT ON leaderboard_snapshots
  FOR EACH ROW EXECUTE FUNCTION leaderboard_snapshots_replace();
-- Check after running (expect the row count to stay the same):
--   INSERT INTO leaderboard_snapshots (period, period_date, entries)
--     SELECT period, period_date, '[]'::jsonb FROM leaderboard_snapshots ORDER BY captured_at DESC LIMIT 1;
--   SELECT period, period_date, jsonb_array_length(entries) FROM leaderboard_snapshots ORDER BY captured_at DESC LIMIT 3;
-- Still open (needs an owner decision and a deploy): the public key can still insert fake entries.
-- The strong fix is a Supabase Edge Function with a shared secret that the extension calls, with INSERT revoked from anon.
-- Housekeeping note: keep at least 45 days of this_month rows; the Leaderboard trend arrows read the daily rows.
