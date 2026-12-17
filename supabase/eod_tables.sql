-- End of Day truck check-ins (replaces the WhatsApp EOD posts).
-- Run once in the Supabase SQL editor. Safe to re-run.

-- ---------- Reports (kept forever; small) ----------
CREATE TABLE IF NOT EXISTS eod_reports (
  id TEXT PRIMARY KEY,
  truck_id TEXT NOT NULL,
  truck_name TEXT NOT NULL,
  load TEXT NOT NULL CHECK (load IN ('mt', 'partial', 'full')),
  dump TEXT CHECK (dump IN ('republic', 'ortiz', 'metal', 'transfer')), -- metal = Nelson Metal (freon/fridges), ortiz = Ortiz Metal
  gas TEXT NOT NULL CHECK (gas IN ('1/4', '1/2', '3/4', 'full')),
  gas_note TEXT,
  submitted_by TEXT NOT NULL CHECK (length(trim(submitted_by)) > 0),
  photos JSONB NOT NULL,          -- [{ slot, path, taken_at }] x 5
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- The rules live in the database too, so a bad submit can't slip through.
  CONSTRAINT eod_dump_matches_load CHECK ((load = 'mt' AND dump IS NULL) OR (load <> 'mt' AND dump IS NOT NULL)),
  CONSTRAINT eod_low_gas_needs_reason CHECK (gas NOT IN ('1/4', '1/2') OR length(trim(coalesce(gas_note, ''))) > 0),
  CONSTRAINT eod_five_photos CHECK (jsonb_typeof(photos) = 'array' AND jsonb_array_length(photos) = 5)
);
CREATE INDEX IF NOT EXISTS idx_eod_reports_truck_time ON eod_reports (truck_id, submitted_at DESC);

ALTER TABLE eod_reports ENABLE ROW LEVEL SECURITY;
-- Crews add reports and everyone reads them. Nobody edits or deletes through the app:
-- a correction is just a newer report.
DROP POLICY IF EXISTS "eod read" ON eod_reports;
DROP POLICY IF EXISTS "eod insert" ON eod_reports;
CREATE POLICY "eod read" ON eod_reports FOR SELECT USING (true);
CREATE POLICY "eod insert" ON eod_reports FOR INSERT WITH CHECK (true);

-- ---------- Photos (deleted after 7 days) ----------
-- Public bucket with unguessable file names; JPEG only, 2 MB max per photo.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('eod-photos', 'eod-photos', true, 2097152, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 2097152, allowed_mime_types = ARRAY['image/jpeg'];

DROP POLICY IF EXISTS "eod photos upload" ON storage.objects;
DROP POLICY IF EXISTS "eod photos list" ON storage.objects;
DROP POLICY IF EXISTS "eod photos cleanup" ON storage.objects;
CREATE POLICY "eod photos upload" ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'eod-photos');
CREATE POLICY "eod photos list" ON storage.objects FOR SELECT
  USING (bucket_id = 'eod-photos');
-- The app clears old photos itself. It can only ever delete photos older than 7 days.
CREATE POLICY "eod photos cleanup" ON storage.objects FOR DELETE
  USING (bucket_id = 'eod-photos' AND created_at < NOW() - INTERVAL '7 days');
