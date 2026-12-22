-- Manager actions for the Feedback inbox (status, reply, delete). Safe to run more than once.
-- Run AFTER app_feedback.sql AND gauntlet_manager.sql (it reuses the coach code check gauntlet_manager_ok).
-- p_status NULL = leave status as is; p_set_reply TRUE = write p_reply (blank clears it).
-- Optional: without it the inbox is read-only (see app_feedback.sql). Wrong code => 'forbidden' (rate limited like the coach view).
CREATE OR REPLACE FUNCTION feedback_set_status(p_code TEXT, p_id TEXT, p_status TEXT DEFAULT NULL, p_reply TEXT DEFAULT NULL, p_set_reply BOOLEAN DEFAULT FALSE) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM gauntlet_manager_ok(p_code);
  IF p_status IS NOT NULL AND p_status NOT IN ('new', 'seen', 'planned', 'done', 'no') THEN RAISE EXCEPTION 'bad status' USING ERRCODE = '22023'; END IF;
  IF char_length(coalesce(p_reply, '')) > 500 THEN RAISE EXCEPTION 'reply too long' USING ERRCODE = '22023'; END IF;
  UPDATE app_feedback SET status = coalesce(p_status, status),
    reply = CASE WHEN p_set_reply THEN NULLIF(btrim(p_reply), '') ELSE reply END WHERE id = p_id;
END $$;
CREATE OR REPLACE FUNCTION feedback_delete(p_code TEXT, p_id TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM gauntlet_manager_ok(p_code);
  DELETE FROM app_feedback WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION feedback_set_status(TEXT, TEXT, TEXT, TEXT, BOOLEAN), feedback_delete(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION feedback_set_status(TEXT, TEXT, TEXT, TEXT, BOOLEAN), feedback_delete(TEXT, TEXT) TO anon, authenticated;
