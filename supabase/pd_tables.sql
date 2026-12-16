-- People Development roster: who runs scenarios, their regular days off, and priority.
-- Run in the Supabase SQL editor. Safe to re-run (won't overwrite edits made in the app).
-- days_off uses 0=Mon 1=Tue 2=Wed 3=Thu 4=Fri 5=Sat 6=Sun (same order as the SLC Calendar).
-- priority: 'core' members get their 2 scenarios first; 'support' members fill the leftover slots.

CREATE TABLE IF NOT EXISTS pd_roster (
  id TEXT PRIMARY KEY,
  att_id TEXT NOT NULL,            -- attendance_members.id
  name TEXT NOT NULL,
  days_off INT[] NOT NULL DEFAULT '{}',
  priority TEXT NOT NULL DEFAULT 'core' CHECK (priority IN ('core', 'support')),
  active BOOLEAN NOT NULL DEFAULT true,
  sort INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE pd_roster ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pd_roster all" ON pd_roster;
CREATE POLICY "pd_roster all" ON pd_roster FOR ALL USING (true) WITH CHECK (true);

-- Seed from the Attendance list by full name.
INSERT INTO pd_roster (id, att_id, name, days_off, priority, sort)
SELECT v.id, a.id, a.name, v.days_off, v.priority, v.sort
FROM (VALUES
  ('pd-brandon', 'brandon ernest',           ARRAY[3,6], 'core',    1),
  ('pd-braxton', 'braxton case',             ARRAY[6,0], 'core',    2),
  ('pd-david',   'david castellano',         ARRAY[1,6], 'core',    3),
  ('pd-tohi',    'tohi heimulli',            ARRAY[4,5], 'core',    4),
  ('pd-leo',     'leonardo veloz rodriguez', ARRAY[2,6], 'support', 5),
  ('pd-keaton',  'keaton shunk',             ARRAY[3,6], 'support', 6)
) AS v(id, lname, days_off, priority, sort)
JOIN attendance_members a ON lower(trim(a.name)) = v.lname
ON CONFLICT (id) DO NOTHING;

-- Check: should return 6 rows.
SELECT name, days_off, priority FROM pd_roster ORDER BY sort;
