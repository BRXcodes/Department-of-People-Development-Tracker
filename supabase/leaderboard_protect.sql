-- Protects synced ops data from being blanked by a bad sync or by anyone holding the public key.
-- NOT RUN YET: review, test on a copy of the database, then run in the Supabase SQL editor. Safe to re-run.
-- Additive: replaces one trigger function and adds one trigger. Deletes nothing.
--
-- Problem: leaderboard_dedupe.sql made the replace trigger SECURITY DEFINER with no checks, so any
-- insert for an existing (period, period_date) deletes the saved board first, even an empty one.
-- Rule here: a saved board with 5+ people is never replaced by a board with fewer than half as many.
-- The skipped insert returns 201 with Prefer: return=minimal, which the extension treats as success.
-- (A new, first-ever row for a date is always accepted, so the empty board saved on the 1st still works.)
CREATE OR REPLACE FUNCTION leaderboard_snapshots_replace() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old_n int;
BEGIN
  SELECT jsonb_array_length(entries) INTO old_n FROM leaderboard_snapshots
    WHERE period = NEW.period AND period_date = NEW.period_date LIMIT 1;
  IF old_n IS NOT NULL AND old_n >= 5 AND jsonb_array_length(NEW.entries) < old_n * 0.5 THEN
    RETURN NULL; -- keep the existing board, silently skip this insert
  END IF;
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
