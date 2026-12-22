-- Lets the app save a backup before a board member is removed (kind 'member_removed'), which the old
-- policy in archives.sql refused. Safe to run again. Replaces only the INSERT policy; nothing is deleted.
DROP POLICY IF EXISTS "archives insert" ON archives;
CREATE POLICY "archives insert" ON archives FOR INSERT
  WITH CHECK (kind IN ('new_week', 'discard_week', 'member_removed') AND jsonb_typeof(data) = 'object');
