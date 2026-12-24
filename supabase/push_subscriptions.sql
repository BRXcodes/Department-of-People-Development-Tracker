-- Reminder devices (one row per phone/browser). Safe to run again. Additive: no row is deleted.
-- v2: the app no longer touches the table. It calls push_register / push_unregister (SECURITY DEFINER functions below), because
-- an upsert or a "delete my own row" needs a SELECT policy and endpoint URLs must stay unreadable with the public key.
-- Read ONLY by the send-reminders edge function (service role, which bypasses RLS).
-- Until this file is re-run, the app falls back to the old direct insert and shows a "server setup is old" note.
-- Known limit of the no-login model: anyone with the public key can register their own device under someone else's
-- member_id and then receives that person's reminder text. Accept it, or put the manager code in front of push_register later.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,                 -- first 32 hex chars of SHA-256(endpoint)
  member_id TEXT NOT NULL,             -- board member id, or the Attendance id when picked from the people list
  att_id TEXT,                         -- attendance_members.id (the person)
  subscription JSONB NOT NULL,         -- browser PushSubscription.toJSON()
  created_at TIMESTAMPTZ DEFAULT NOW(),
  last_ok_at TIMESTAMPTZ
);
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS att_id TEXT;
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS last_ok_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS push_subscriptions_att_idx ON push_subscriptions (att_id);
CREATE INDEX IF NOT EXISTS push_subscriptions_member_idx ON push_subscriptions (member_id);
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "push insert" ON push_subscriptions;
DROP POLICY IF EXISTS "push delete" ON push_subscriptions;
REVOKE ALL ON push_subscriptions FROM anon, authenticated;
-- Add or replace this device's row. Same endpoint allow-list as the sender (isAllowedPushEndpoint in send-reminders/logic.mjs),
-- size caps, and at most 500 devices in total (a flood of fake rows would make every 5-minute run send thousands of requests).
CREATE OR REPLACE FUNCTION push_register(p_id TEXT, p_member_id TEXT, p_att_id TEXT, p_sub JSONB) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE ep TEXT := p_sub ->> 'endpoint';
BEGIN
  IF NOT coalesce(
       jsonb_typeof(p_sub) = 'object' AND pg_column_size(p_sub) <= 2000 AND p_id ~ '^[0-9a-f]{32}$'
       AND ep ~* '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|android\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)/[^[:space:]]+$'
       AND length(p_sub -> 'keys' ->> 'p256dh') BETWEEN 80 AND 100 AND length(p_sub -> 'keys' ->> 'auth') BETWEEN 16 AND 30
       AND length(ep) <= 900 AND length(p_member_id) BETWEEN 1 AND 100 AND coalesce(length(p_att_id), 0) <= 100, false) THEN
    RAISE EXCEPTION 'bad subscription' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM push_subscriptions WHERE id = p_id) AND (SELECT count(*) FROM push_subscriptions) >= 500 THEN
    RAISE EXCEPTION 'too many devices' USING ERRCODE = '54000';
  END IF;
  INSERT INTO push_subscriptions (id, member_id, att_id, subscription) VALUES (p_id, p_member_id, p_att_id, p_sub)
    ON CONFLICT (id) DO UPDATE SET member_id = EXCLUDED.member_id, att_id = EXCLUDED.att_id, subscription = EXCLUDED.subscription;
END $$;
-- Remove one device by its id (a hash of its endpoint, which only that device knows).
CREATE OR REPLACE FUNCTION push_unregister(p_id TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ DELETE FROM push_subscriptions WHERE id = p_id $$;
REVOKE ALL ON FUNCTION push_register(TEXT, TEXT, TEXT, JSONB), push_unregister(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION push_register(TEXT, TEXT, TEXT, JSONB), push_unregister(TEXT) TO anon, authenticated;
