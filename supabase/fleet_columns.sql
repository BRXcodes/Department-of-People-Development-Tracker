-- Fleet: who reported/fixed, categories, repeat reports, can't-drive flag.
-- Safe to run more than once. Run in the Supabase SQL editor.
-- All columns are optional, so people tasks in the same table are unaffected.

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS category TEXT;             -- tarp, windshield, brakes, ...
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reported_by TEXT;          -- name remembered on the device
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS resolved_by TEXT;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reported_at TIMESTAMPTZ;   -- null for issues logged before this change
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS last_reported_at TIMESTAMPTZ;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS report_count INT NOT NULL DEFAULT 1;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS down BOOLEAN NOT NULL DEFAULT false; -- "can't drive it"

-- New rows get a report time automatically. Existing rows stay null (their real date is unknown).
ALTER TABLE tasks ALTER COLUMN reported_at SET DEFAULT NOW();
