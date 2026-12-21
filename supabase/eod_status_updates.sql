-- Manager status updates for End of Day (e.g. a partial that another team topped up).
-- Run once in the Supabase SQL editor. Safe to re-run.
-- A truck's status is whichever is newer: its last End of Day report or its last update here.
CREATE TABLE IF NOT EXISTS eod_status_updates (
  id TEXT PRIMARY KEY,
  truck_id TEXT NOT NULL,
  truck_name TEXT NOT NULL,
  load TEXT NOT NULL CHECK (load IN ('mt', 'partial', 'full')),
  dump TEXT CHECK (dump IN ('republic', 'ortiz', 'metal', 'transfer')), -- metal = Nelson Metal, ortiz = Ortiz Metal
  note TEXT,
  updated_by TEXT NOT NULL CHECK (length(trim(updated_by)) > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT upd_dump_matches_load CHECK ((load = 'mt' AND dump IS NULL) OR (load <> 'mt' AND dump IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_eod_updates_truck_time ON eod_status_updates (truck_id, updated_at DESC);
ALTER TABLE eod_status_updates ENABLE ROW LEVEL SECURITY;
-- Everyone reads; the app only offers the form to managers. Nothing is edited or deleted:
-- a correction is just a newer update.
DROP POLICY IF EXISTS "eod updates read" ON eod_status_updates;
DROP POLICY IF EXISTS "eod updates insert" ON eod_status_updates;
CREATE POLICY "eod updates read" ON eod_status_updates FOR SELECT USING (true);
CREATE POLICY "eod updates insert" ON eod_status_updates FOR INSERT WITH CHECK (true);
