-- Fleet repair log: what was done when an issue was fixed, and what it cost.
-- Additive and safe to run more than once. Run in the Supabase SQL editor.
-- Until this runs, the app appends "Fixed: ..." to the issue's description instead.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS resolution_note TEXT;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS cost NUMERIC(10,2);
