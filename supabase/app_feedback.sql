-- In-app Feedback (bugs and ideas). Additive and safe to run more than once.
-- Run in the Supabase SQL editor. The app hides Feedback sending ("needs setup") until this exists.
CREATE TABLE IF NOT EXISTS app_feedback (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL DEFAULT 'idea',   -- 'bug' | 'idea'
  category    TEXT NOT NULL DEFAULT 'other',  -- eod | leaderboard | attendance | gauntlet | other
  message     TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 1000),
  author      TEXT,                           -- optional, blank = anonymous
  page        TEXT,                           -- screen the person was on
  device      TEXT,                           -- first 160 chars of the user agent
  status      TEXT NOT NULL DEFAULT 'new',    -- new | seen | planned | done | no
  reply       TEXT,                           -- short manager reply
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_feedback_created ON app_feedback (created_at DESC);

ALTER TABLE app_feedback ENABLE ROW LEVEL SECURITY;
-- Same open policy as shop_posts (the app's current light-lock model). Anyone holding the anon key can
-- change status/reply, so treat Feedback as non-sensitive. Tighten together with the security round.
DROP POLICY IF EXISTS "Allow all for app_feedback" ON app_feedback;
CREATE POLICY "Allow all for app_feedback" ON app_feedback FOR ALL USING (true) WITH CHECK (true);
