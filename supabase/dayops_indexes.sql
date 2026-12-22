-- Day-ops: indexes only. Additive and safe to run more than once. No data changes.
-- The Day Planner and Attendance page look up incidents by person and date.
CREATE INDEX IF NOT EXISTS idx_attendance_incidents_emp_date ON attendance_incidents(employee_id, date);
CREATE INDEX IF NOT EXISTS idx_safety_incidents_emp_type ON safety_incidents(employee_id, type);
