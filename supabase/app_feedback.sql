-- In-app Feedback (bugs and ideas). Additive and safe to run more than once.
-- Run in the Supabase SQL editor. The app hides Feedback sending ("needs setup") until this exists.
--
-- ACCESS MODEL (v2). The inbox is a manager view but the app has no real sign-in, so the public (anon) key cannot tell a manager
-- from anyone else. Tightest policy that still lets the app work:
--   INSERT  anyone, only kind bug|idea, a known category, status 'new', no reply, length-capped text, and only these columns.
--   SELECT  anyone, only rows from the last 180 days, all columns. TRADEOFF: the inbox reads author, page and device, and
--           without sign-in "manager only" cannot be enforced, so anyone holding the public key can read recent feedback
--           (names the senders typed, screen, first 160 chars of the user agent). Do not collect anything more sensitive here.
--   UPDATE / DELETE  none for the public key. Status, reply and delete go through feedback_manager.sql (functions that need the
--           coach code from gauntlet_manager.sql). Until that file is run AND Feedback.jsx calls it, the inbox can read but
--           cannot change status or delete: see requests-sql.md.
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
DROP POLICY IF EXISTS "Allow all for app_feedback" ON app_feedback;
DROP POLICY IF EXISTS "feedback read" ON app_feedback;
DROP POLICY IF EXISTS "feedback insert" ON app_feedback;
DROP POLICY IF EXISTS "feedback update" ON app_feedback;
CREATE POLICY "feedback read" ON app_feedback FOR SELECT USING (created_at > NOW() - interval '180 days');
CREATE POLICY "feedback insert" ON app_feedback FOR INSERT WITH CHECK (
  kind IN ('bug', 'idea') AND category IN ('eod', 'leaderboard', 'attendance', 'gauntlet', 'other')
  AND status = 'new' AND reply IS NULL
  AND char_length(id) <= 64 AND char_length(coalesce(author, '')) <= 60 AND char_length(coalesce(page, '')) <= 80
  AND char_length(coalesce(device, '')) <= 160);
REVOKE ALL ON app_feedback FROM anon, authenticated;
GRANT SELECT ON app_feedback TO anon, authenticated;
GRANT INSERT (id, kind, category, message, author, page, device) ON app_feedback TO anon, authenticated;
