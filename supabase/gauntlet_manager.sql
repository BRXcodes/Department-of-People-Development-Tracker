-- The Gauntlet, manager view (ADDITIVE, idempotent, safe to run more than once). Does not touch gauntlet_scores or gauntlet_tables.sql.
-- Run AFTER gauntlet_tables.sql: Supabase dashboard > SQL editor > paste > Run. Until it is run, the app hides the coach view ("needs setup")
-- and lesson/assignment features quietly do nothing.
--
-- WHAT IT ADDS
--   gauntlet_lessons      one row per finished lesson run (player, lesson 1-8, seed, stars, passed). Operators can only INSERT.
--   gauntlet_assignments  "coach picked" challenges. Operators can only READ active ones; managers write through functions.
--   gauntlet_manager_key  one row holding the HASH of the coach code. Nobody can read or write it with the public key.
--   functions gauntlet_manager_scores / _lessons / _assign / _archive: each needs the coach code. Without it they raise 'forbidden'.
--
-- WHY A CODE: the app has no sign-in, so the public key cannot tell a coach from an operator. skills, overtime and dump counts of
-- individual players are therefore NOT exposed by any view. They come out only through the functions, which check the code.
-- The code can be the same as the manager password (the app passes it along when a manager is logged in) but is stored only as a hash.
--
-- SET OR CHANGE THE CODE (run once in the SQL editor; replace YOUR CODE; this file never contains it):
--   INSERT INTO gauntlet_manager_key (id, code_hash) VALUES (1, encode(sha256(convert_to('YOUR CODE', 'UTF8')), 'hex'))
--     ON CONFLICT (id) DO UPDATE SET code_hash = EXCLUDED.code_hash;
-- TURN THE COACH VIEW OFF:  DELETE FROM gauntlet_manager_key;

-- ---- coach code (hash only) ----
CREATE TABLE IF NOT EXISTS gauntlet_manager_key (
  id INT PRIMARY KEY CHECK (id = 1),
  code_hash TEXT NOT NULL
);
ALTER TABLE gauntlet_manager_key ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gauntlet_manager_key FROM anon, authenticated;

-- ---- lesson runs ----
CREATE TABLE IF NOT EXISTS gauntlet_lessons (
  id BIGSERIAL PRIMARY KEY,
  player TEXT NOT NULL CHECK (char_length(btrim(player)) BETWEEN 1 AND 40),
  player_key TEXT GENERATED ALWAYS AS (lower(regexp_replace(player, E'[\\s\\u200B-\\u200D\\uFEFF]+', '', 'g'))) STORED,
  lesson INT NOT NULL CHECK (lesson BETWEEN 1 AND 8),
  seed TEXT NOT NULL CHECK (char_length(seed) BETWEEN 1 AND 40),
  stars INT NOT NULL CHECK (stars BETWEEN 0 AND 3),
  passed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS gauntlet_lessons_run ON gauntlet_lessons (player_key, lesson, seed);
CREATE INDEX IF NOT EXISTS gauntlet_lessons_created ON gauntlet_lessons (created_at);
ALTER TABLE gauntlet_lessons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "gauntlet lessons insert" ON gauntlet_lessons;
CREATE POLICY "gauntlet lessons insert" ON gauntlet_lessons FOR INSERT TO anon, authenticated WITH CHECK (true);
REVOKE ALL ON gauntlet_lessons FROM anon, authenticated;
GRANT INSERT (player, lesson, seed, stars, passed) ON gauntlet_lessons TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE gauntlet_lessons_id_seq TO anon, authenticated;

-- ---- assigned challenges ("Coach picked") ----
CREATE TABLE IF NOT EXISTS gauntlet_assignments (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('lesson', 'daily')),
  lesson INT CHECK (lesson BETWEEN 1 AND 8),
  target_type TEXT NOT NULL CHECK (target_type IN ('everyone', 'person')),
  target TEXT CHECK (target IS NULL OR char_length(target) <= 40),   -- player_key when target_type = 'person'
  note TEXT CHECK (note IS NULL OR char_length(note) <= 140),
  due DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  archived_at TIMESTAMPTZ
);
ALTER TABLE gauntlet_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "gauntlet assignments read" ON gauntlet_assignments;
CREATE POLICY "gauntlet assignments read" ON gauntlet_assignments FOR SELECT TO anon, authenticated USING (archived_at IS NULL);
REVOKE ALL ON gauntlet_assignments FROM anon, authenticated;
GRANT SELECT (id, kind, lesson, target_type, target, note, due, created_at, archived_at) ON gauntlet_assignments TO anon, authenticated;

-- ---- code check (internal: not callable with the public key) ----
CREATE OR REPLACE FUNCTION gauntlet_manager_ok(p_code TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h TEXT;
BEGIN
  SELECT code_hash INTO h FROM gauntlet_manager_key WHERE id = 1;
  IF h IS NULL THEN RAISE EXCEPTION 'gauntlet manager code not set' USING ERRCODE = 'P0001'; END IF;
  IF p_code IS NULL OR encode(sha256(convert_to(p_code, 'UTF8')), 'hex') <> h THEN
    PERFORM pg_sleep(1);                                   -- slows down guessing
    RAISE EXCEPTION 'forbidden: wrong code' USING ERRCODE = '42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION gauntlet_manager_ok(TEXT) FROM PUBLIC, anon, authenticated;

-- ---- coach reads ----
CREATE OR REPLACE FUNCTION gauntlet_manager_scores(p_code TEXT, p_days INT DEFAULT 70)
RETURNS TABLE (player TEXT, day DATE, plan_over INT, curve_over INT, total_over INT, pct_over NUMERIC, stars INT, best_cost INT,
               skills TEXT[], overtime_min INT, dump_count INT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM gauntlet_manager_ok(p_code);
  RETURN QUERY
    SELECT s.player, s.day, s.plan_over, s.curve_over, s.total_over, s.pct_over, s.stars, s.best_cost, s.skills, s.overtime_min, s.dump_count
    FROM gauntlet_scores s
    WHERE cardinality(s.flags) = 0 AND s.day >= (NOW() AT TIME ZONE 'America/Denver')::date - LEAST(GREATEST(p_days, 1), 200)
    ORDER BY s.day DESC LIMIT 3000;
END $$;
CREATE OR REPLACE FUNCTION gauntlet_manager_lessons(p_code TEXT, p_days INT DEFAULT 200)
RETURNS TABLE (player TEXT, lesson INT, seed TEXT, stars INT, passed BOOLEAN, created_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM gauntlet_manager_ok(p_code);
  RETURN QUERY
    SELECT l.player, l.lesson, l.seed, l.stars, l.passed, l.created_at FROM gauntlet_lessons l
    WHERE l.created_at >= NOW() - (LEAST(GREATEST(p_days, 1), 400) || ' days')::interval
    ORDER BY l.created_at DESC LIMIT 5000;
END $$;
-- ---- coach writes ----
CREATE OR REPLACE FUNCTION gauntlet_manager_assign(p_code TEXT, p_kind TEXT, p_lesson INT, p_target_type TEXT, p_target TEXT, p_note TEXT, p_due DATE)
RETURNS BIGINT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id BIGINT;
BEGIN
  PERFORM gauntlet_manager_ok(p_code);
  INSERT INTO gauntlet_assignments (kind, lesson, target_type, target, note, due)
  VALUES (p_kind, CASE WHEN p_kind = 'lesson' THEN p_lesson END, p_target_type,
          CASE WHEN p_target_type = 'person' THEN lower(regexp_replace(p_target, E'[\\s\\u200B-\\u200D\\uFEFF]+', '', 'g')) END,
          NULLIF(btrim(p_note), ''), p_due)
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;
CREATE OR REPLACE FUNCTION gauntlet_manager_archive(p_code TEXT, p_id BIGINT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM gauntlet_manager_ok(p_code);
  UPDATE gauntlet_assignments SET archived_at = NOW() WHERE id = p_id AND archived_at IS NULL;
END $$;
REVOKE ALL ON FUNCTION gauntlet_manager_scores(TEXT, INT), gauntlet_manager_lessons(TEXT, INT),
  gauntlet_manager_assign(TEXT, TEXT, INT, TEXT, TEXT, TEXT, DATE), gauntlet_manager_archive(TEXT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gauntlet_manager_scores(TEXT, INT), gauntlet_manager_lessons(TEXT, INT),
  gauntlet_manager_assign(TEXT, TEXT, INT, TEXT, TEXT, TEXT, DATE), gauntlet_manager_archive(TEXT, BIGINT) TO anon, authenticated;
