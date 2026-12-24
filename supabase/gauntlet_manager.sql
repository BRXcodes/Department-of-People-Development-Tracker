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
-- Use a SEPARATE, long, random coach code. Do NOT reuse the manager password: it is shipped in the app bundle, so anyone could read it and call these functions.
-- The manager types the coach code once per session; it is never bundled and is stored only as a hash.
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

-- Lesson hardening (NOT VALID so old rows are not re-checked; each added once): same roster-style name rule as gauntlet_scores,
-- a plain seed format, and a flood guard: 30 runs per minute per player plus a loose global cap of 300 per minute.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('gl_name_chars', 'CHECK (player ~ ''^[[:alpha:]][[:alpha:] .''''-]{0,39}$'')'),
    ('gl_seed_chars', 'CHECK (seed ~ ''^[A-Za-z0-9:_.|/ -]{1,40}$'')')
  ) AS t(name, def)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name AND conrelid = 'gauntlet_lessons'::regclass) THEN
      EXECUTE format('ALTER TABLE gauntlet_lessons ADD CONSTRAINT %I %s NOT VALID', c.name, c.def);
    END IF;
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION gauntlet_lessons_flood() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF (SELECT count(*) FROM gauntlet_lessons WHERE player_key = lower(regexp_replace(NEW.player, E'[\\s\\u200B-\\u200D\\uFEFF]+', '', 'g')) AND created_at > NOW() - interval '1 minute') > 30
     OR (SELECT count(*) FROM gauntlet_lessons WHERE created_at > NOW() - interval '1 minute') > 300 THEN
    RAISE EXCEPTION 'slow down' USING ERRCODE = '54000';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION gauntlet_lessons_flood() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS gauntlet_lessons_flood_t ON gauntlet_lessons;
CREATE TRIGGER gauntlet_lessons_flood_t BEFORE INSERT ON gauntlet_lessons FOR EACH ROW EXECUTE FUNCTION gauntlet_lessons_flood();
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
-- Wrong guesses queue behind one database-wide advisory lock and each holds it for 1 second, so the database accepts
-- at most one wrong guess per second however many connections an attacker opens. The right code never takes the lock,
-- so a flood of wrong guesses cannot lock the coach out. A missing key gives the same 'forbidden' as a wrong code
-- (no hint whether the coach view is set up). Use a long, unique coach code: it is stored as an unsalted SHA-256.
CREATE OR REPLACE FUNCTION gauntlet_manager_ok(p_code TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE h TEXT;
BEGIN
  SELECT code_hash INTO h FROM gauntlet_manager_key WHERE id = 1;
  IF h IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_code IS NULL OR length(p_code) > 200 OR encode(sha256(convert_to(p_code, 'UTF8')), 'hex') <> h THEN
    PERFORM pg_advisory_xact_lock(727001);
    PERFORM pg_sleep(1);
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION gauntlet_manager_ok(TEXT) FROM PUBLIC, anon, authenticated;
-- ---- coach reads ----
CREATE OR REPLACE FUNCTION gauntlet_manager_scores(p_code TEXT, p_days INT DEFAULT 70)
RETURNS TABLE (player TEXT, day DATE, plan_over INT, curve_over INT, total_over INT, pct_over NUMERIC, stars INT, best_cost INT,
               skills TEXT[], overtime_min INT, dump_count INT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE new_id BIGINT;
BEGIN
  PERFORM gauntlet_manager_ok(p_code);
  IF p_target_type = 'person' AND coalesce(btrim(p_target), '') = '' THEN RAISE EXCEPTION 'target required' USING ERRCODE = '22023'; END IF;
  INSERT INTO gauntlet_assignments (kind, lesson, target_type, target, note, due)
  VALUES (p_kind, CASE WHEN p_kind = 'lesson' THEN p_lesson END, p_target_type,
          CASE WHEN p_target_type = 'person' THEN lower(regexp_replace(p_target, E'[\\s\\u200B-\\u200D\\uFEFF]+', '', 'g')) END,
          NULLIF(btrim(p_note), ''), p_due)
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;
CREATE OR REPLACE FUNCTION gauntlet_manager_archive(p_code TEXT, p_id BIGINT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM gauntlet_manager_ok(p_code);
  UPDATE gauntlet_assignments SET archived_at = NOW() WHERE id = p_id AND archived_at IS NULL;
END $$;
REVOKE ALL ON FUNCTION gauntlet_manager_scores(TEXT, INT), gauntlet_manager_lessons(TEXT, INT),
  gauntlet_manager_assign(TEXT, TEXT, INT, TEXT, TEXT, TEXT, DATE), gauntlet_manager_archive(TEXT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gauntlet_manager_scores(TEXT, INT), gauntlet_manager_lessons(TEXT, INT),
  gauntlet_manager_assign(TEXT, TEXT, INT, TEXT, TEXT, TEXT, DATE), gauntlet_manager_archive(TEXT, BIGINT) TO anon, authenticated;
