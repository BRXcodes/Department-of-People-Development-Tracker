-- HQ: employee profiles, coaching logs
-- Run in Supabase SQL editor.

-- Extended profile data for any employee (attendance_members OR safety_members)
-- employee_id matches the id from attendance_members (same id reused in safety_members)
CREATE TABLE IF NOT EXISTS employee_profiles (
  id TEXT PRIMARY KEY,          -- same id as attendance_members / safety_members
  name TEXT NOT NULL,
  role TEXT,                    -- e.g. 'Crew Leader', 'Driver', 'CSR'
  hire_date DATE,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Coaching sessions: auto-generated or manually created, one per conversation
CREATE TABLE IF NOT EXISTS coaching_logs (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  trigger TEXT,                 -- 'attendance_yellow' | 'attendance_red' | 'safety_yellow' | 'safety_red' | 'manual'
  title TEXT NOT NULL,
  outcome TEXT,                 -- notes from the conversation
  action_required TEXT,         -- what the employee agreed to do
  follow_up_date DATE,
  completed_at TIMESTAMPTZ,     -- null = open, set = resolved
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Wins / positive recognition
CREATE TABLE IF NOT EXISTS employee_wins (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  title TEXT NOT NULL,
  note TEXT,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coaching_logs_employee ON coaching_logs(employee_id);
CREATE INDEX IF NOT EXISTS idx_employee_wins_employee ON employee_wins(employee_id);

ALTER TABLE employee_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE coaching_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_wins ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all for employee_profiles" ON employee_profiles FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for coaching_logs" ON coaching_logs FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for employee_wins" ON employee_wins FOR ALL USING (true) WITH CHECK (true);
