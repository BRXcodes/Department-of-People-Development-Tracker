-- Reminder devices (one row per phone/browser). Safe to run again. Additive only.
-- Written by the app when someone taps "Enable Reminders"; read ONLY by the send-reminders edge function
-- (service role, which bypasses RLS). Endpoint URLs are secrets, so the app gets no SELECT.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,                 -- first 32 hex chars of SHA-256(endpoint)
  member_id TEXT NOT NULL,             -- board member id, or the Attendance id when picked from the people list
  att_id TEXT,                         -- attendance_members.id (the person)
  subscription JSONB NOT NULL,         -- browser PushSubscription.toJSON()
  created_at TIMESTAMPTZ DEFAULT NOW(),
  last_ok_at TIMESTAMPTZ
);
-- If the table already existed from the older version, add the new columns.
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS att_id TEXT;
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS last_ok_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS push_subscriptions_att_idx ON push_subscriptions (att_id);
CREATE INDEX IF NOT EXISTS push_subscriptions_member_idx ON push_subscriptions (member_id);
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "push insert" ON push_subscriptions;
DROP POLICY IF EXISTS "push delete" ON push_subscriptions;
-- Insert only a well-formed browser subscription pointing at https.
CREATE POLICY "push insert" ON push_subscriptions FOR INSERT
  WITH CHECK (
    jsonb_typeof(subscription) = 'object'
    AND subscription ->> 'endpoint' LIKE 'https://%'
    AND length(subscription ->> 'endpoint') < 1000
    AND (subscription -> 'keys' ->> 'p256dh') IS NOT NULL
    AND (subscription -> 'keys' ->> 'auth') IS NOT NULL
  );
-- A device can remove its own row (the id is a hash of its endpoint, which only that device knows).
-- Limit of the no-login model: anyone with the anon key could also delete rows. Re-subscribing restores them.
CREATE POLICY "push delete" ON push_subscriptions FOR DELETE USING (true);
