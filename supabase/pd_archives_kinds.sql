-- Lets the app save a backup before something is removed. Kinds allowed: the two from archives.sql ('new_week', 'discard_week')
-- plus 'member_removed' (People Dev board member), 'attendance_member' and 'safety_member' (Attendance / Safety person removal).
-- Safe to run again. Replaces only the INSERT policy; nothing is deleted. Needs archives.sql first.
-- To add a kind later: add it to the list below and run the file again.
DROP POLICY IF EXISTS "archives insert" ON archives;
CREATE POLICY "archives insert" ON archives FOR INSERT
  WITH CHECK (kind IN ('new_week', 'discard_week', 'member_removed', 'attendance_member', 'safety_member')
              AND jsonb_typeof(data) = 'object' AND char_length(label) <= 200 AND pg_column_size(data) <= 2000000);
