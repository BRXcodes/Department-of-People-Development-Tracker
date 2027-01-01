-- Start of Day (SOD): a team member checks out a truck each morning. Run once in the Supabase SQL editor. Safe to re-run.
-- One row per truck per day (the morning check-out). Captures a Motive pre-trip screenshot and, if the crew takes
-- extra tools, what they took + a photo. Taking a tool adds a required "Return: <tools>" photo to that truck's EOD.
-- SOD is optional (not every truck goes out) and records who checked out the truck -> feeds the crew assignment.
CREATE TABLE IF NOT EXISTS sod_reports (
  id TEXT PRIMARY KEY,
  truck_id TEXT NOT NULL,
  truck_name TEXT NOT NULL,
  day DATE NOT NULL CHECK (day >= DATE '2024-01-01'),
  checked_out_by TEXT NOT NULL CHECK (length(trim(checked_out_by)) > 0 AND length(checked_out_by) <= 60),
  motive_photo TEXT NOT NULL,              -- storage path: pre-trip (Motive) screenshot, kept ~24h (sod-motive/ folder)
  took_tools BOOLEAN NOT NULL DEFAULT false,
  tools TEXT CHECK (length(tools) <= 200), -- free text, e.g. "Straps, Dolly, Sawzall"; null when took_tools = false
  tool_photo TEXT,                         -- storage path: photo of the tools taken; null when took_tools = false
  tool_returned_photo TEXT,                -- storage path: set on EOD when the tools are photographed back
  returned_at TIMESTAMPTZ,
  clipboard TEXT CHECK (length(clipboard) <= 40),  -- which clipboard was taken, e.g. "SLC1" (optional; EOD already photographs it)
  phone TEXT CHECK (length(phone) <= 40),          -- which phone was taken, e.g. "UC1" (optional)
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT sod_one_per_truck_day UNIQUE (truck_id, day),
  CONSTRAINT sod_tools_consistent CHECK ((took_tools AND tools IS NOT NULL AND tool_photo IS NOT NULL) OR (NOT took_tools))
);
-- Add the optional clipboard/phone labels to an already-created table (no-op on a fresh one). Safe to re-run.
ALTER TABLE sod_reports ADD COLUMN IF NOT EXISTS clipboard TEXT;
ALTER TABLE sod_reports ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE INDEX IF NOT EXISTS idx_sod_day ON sod_reports (day DESC);
ALTER TABLE sod_reports ENABLE ROW LEVEL SECURITY;
-- Everyone reads; the app offers the form to crews. Check-out inserts; returning a tool is an UPDATE from EOD.
DROP POLICY IF EXISTS "sod read" ON sod_reports;
DROP POLICY IF EXISTS "sod insert" ON sod_reports;
DROP POLICY IF EXISTS "sod update" ON sod_reports;
CREATE POLICY "sod read" ON sod_reports FOR SELECT USING (true);
CREATE POLICY "sod insert" ON sod_reports FOR INSERT WITH CHECK (returned_at IS NULL AND tool_returned_photo IS NULL);
CREATE POLICY "sod update" ON sod_reports FOR UPDATE USING (true) WITH CHECK (true);
-- (no DELETE policy for the public key)
