-- Backups of anything the app deletes in bulk (New Week on a task board, Discard week on People Dev).
-- The app saves a copy here first, so a mistake can be undone. Run in the Supabase SQL editor.
--
-- To see recent backups:
--   SELECT id, kind, label, created_at FROM archives ORDER BY created_at DESC LIMIT 20;
-- To get one back, ask for it to be restored from its `data` (tasks, completions, schedule rows...).
CREATE TABLE IF NOT EXISTS archives (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL,              -- 'new_week' | 'discard_week' (+ more kinds: see pd_archives_kinds.sql)
  label TEXT NOT NULL,             -- e.g. 'People Development board' or 'Week of 2026-12-14'
  data JSONB NOT NULL,             -- the rows that were deleted
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE archives ENABLE ROW LEVEL SECURITY;

-- Add and read backups. Never change or delete them from the app.
DROP POLICY IF EXISTS "archives read" ON archives;
DROP POLICY IF EXISTS "archives insert" ON archives;
CREATE POLICY "archives read" ON archives FOR SELECT USING (true);
CREATE POLICY "archives insert" ON archives FOR INSERT WITH CHECK (kind IN ('new_week', 'discard_week') AND jsonb_typeof(data) = 'object');
