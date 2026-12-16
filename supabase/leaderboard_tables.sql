-- Leaderboard snapshots, written by the "Team Manager Sync" browser extension
-- whenever a logged-in manager opens ops.1800gotjunk.com. Run in the Supabase SQL editor.
--
-- Each sync inserts one row per period. The app reads the newest row.
-- Dollar revenue is stripped by the extension before upload.

CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
  id BIGSERIAL PRIMARY KEY,
  period TEXT NOT NULL,          -- 'this_month' | 'last_month'
  period_date DATE NOT NULL,     -- the date sent to the ops API (as-of date)
  entries JSONB NOT NULL,        -- array of per-person stats
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_snapshots_latest
  ON leaderboard_snapshots (period, captured_at DESC);

ALTER TABLE leaderboard_snapshots ENABLE ROW LEVEL SECURITY;

-- Least privilege: the public key can read and add snapshots, but not change or delete them.
DROP POLICY IF EXISTS "leaderboard read" ON leaderboard_snapshots;
DROP POLICY IF EXISTS "leaderboard insert" ON leaderboard_snapshots;
CREATE POLICY "leaderboard read" ON leaderboard_snapshots FOR SELECT USING (true);
CREATE POLICY "leaderboard insert" ON leaderboard_snapshots FOR INSERT
  WITH CHECK (period IN ('this_month', 'last_month') AND jsonb_typeof(entries) = 'array');

-- Optional housekeeping, run whenever: keep 90 days of history.
-- DELETE FROM leaderboard_snapshots WHERE captured_at < NOW() - INTERVAL '90 days';
