-- The Gauntlet (operator training game), SQL v2: one scored Daily per player per Denver date, hardened.
--
-- HOW TO RUN: Supabase dashboard > SQL editor > paste this whole file > Run. It is idempotent (safe to run again, also over the v1 table).
-- Until it is run, the app works but Daily scores stay on the device (the table answers 404; the app retries later).
-- Not run by the app or by any deploy. Test it on a scratch project first if you can.
--
-- WHAT THE PUBLIC (anon) KEY CAN DO
--   * INSERT one row per player per Denver date, only for today's date, only plausible values. No UPDATE, no DELETE.
--   * SELECT only through the view gauntlet_scores_public (no created_at, no flags, no plan; flagged rows hidden).
-- Scores: pct_over = minutes over the best plan as a percent of the best cost, capped to 0..25 (lower is better).
-- Weekly score = average of a player's best 3 Dailies (computed in the app). Rank bands come from the median of the last 10.
--
-- HOW TO RETIRE CHEATS (run in the SQL editor, which bypasses RLS):
--   SELECT id, player, day, total_over, pct_over, flags, created_at FROM gauntlet_scores WHERE cardinality(flags) > 0 ORDER BY id DESC;  -- who tripped a flag
--   UPDATE gauntlet_scores SET flags = flags || ARRAY['manual'] WHERE id = 123;     -- hide one row from the board (kept as evidence)
--   DELETE FROM gauntlet_scores WHERE id = 123;                                    -- remove it (the player may then replay that day)
--   DELETE FROM gauntlet_scores WHERE player_key = 'samlee' AND day = '2026-12-16'; -- same by name; player_key = lower case without spaces
-- Back up first: SELECT * FROM gauntlet_scores; > export CSV. Rows with flags are hidden automatically; "manual" is for your own calls.

CREATE TABLE IF NOT EXISTS gauntlet_scores (
  id BIGSERIAL PRIMARY KEY,
  player TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'daily' CHECK (mode = 'daily'),
  day DATE NOT NULL,                       -- the Denver date of the Daily
  plan_over INT NOT NULL,
  curve_over INT NOT NULL,
  total_over INT NOT NULL,
  stars INT NOT NULL CHECK (stars BETWEEN 0 AND 3),
  plan_cost INT NOT NULL,                  -- player's planning cost, minutes
  best_cost INT NOT NULL,                  -- our best planning cost, minutes
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- v2 columns (also upgrades a v1 table).
ALTER TABLE gauntlet_scores ADD COLUMN IF NOT EXISTS player_key TEXT
  GENERATED ALWAYS AS (lower(regexp_replace(player, E'[\\s\\u200B-\\u200D\\uFEFF]+', '', 'g'))) STORED;
ALTER TABLE gauntlet_scores ADD COLUMN IF NOT EXISTS pct_over NUMERIC(4,1) NOT NULL DEFAULT 0;
ALTER TABLE gauntlet_scores ADD COLUMN IF NOT EXISTS plan JSONB;                                  -- submitted routes, for audit (jobIds per truck)
ALTER TABLE gauntlet_scores ADD COLUMN IF NOT EXISTS skills TEXT[] NOT NULL DEFAULT '{}';         -- skill tags of the mistakes (coach)
ALTER TABLE gauntlet_scores ADD COLUMN IF NOT EXISTS overtime_min INT NOT NULL DEFAULT 0;
ALTER TABLE gauntlet_scores ADD COLUMN IF NOT EXISTS dump_count INT NOT NULL DEFAULT 0;
ALTER TABLE gauntlet_scores ADD COLUMN IF NOT EXISTS flags TEXT[] NOT NULL DEFAULT '{}';          -- set by the trigger only

-- Plausibility CHECKs (each added once; re-running skips existing ones).
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('gs_name_len',   'CHECK (char_length(btrim(player)) BETWEEN 1 AND 40)'),
    -- roster-style names: a letter first, then letters, spaces, dots, apostrophes, hyphens (no digits, emoji or zero-width characters)
    ('gs_name_chars', 'CHECK (player ~ ''^[[:alpha:]][[:alpha:] .''''-]{0,39}$'')'),
    ('gs_best_range', 'CHECK (best_cost BETWEEN 60 AND 4000)'),
    ('gs_plan_range', 'CHECK (plan_cost BETWEEN 0 AND 8000 AND plan_over BETWEEN -2000 AND 6000)'),
    ('gs_curve_range','CHECK (curve_over BETWEEN 0 AND 3000)'),
    ('gs_total_sum',  'CHECK (total_over = plan_over + curve_over)'),
    ('gs_plan_cost',  'CHECK (plan_cost = best_cost + plan_over)'),
    ('gs_total_sane', 'CHECK (total_over >= -(best_cost * 0.5))'),                       -- cannot beat our best by more than half
    ('gs_pct_range',  'CHECK (pct_over BETWEEN 0 AND 25)'),
    -- pct_over must be the capped percent of total_over (0.11 allows rounding)
    ('gs_pct_match',  'CHECK (abs(pct_over - LEAST(25, GREATEST(0, 100.0 * total_over / best_cost))) <= 0.11)'),
    ('gs_overtime',   'CHECK (overtime_min BETWEEN 0 AND 1500)'),
    ('gs_dumps',      'CHECK (dump_count BETWEEN 0 AND 40)'),
    ('gs_skills',     'CHECK (cardinality(skills) <= 8)'),
    ('gs_plan_size',  'CHECK (plan IS NULL OR octet_length(plan::text) <= 8000)')
  ) AS t(name, def)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name AND conrelid = 'gauntlet_scores'::regclass) THEN
      EXECUTE format('ALTER TABLE gauntlet_scores ADD CONSTRAINT %I %s NOT VALID', c.name, c.def);  -- NOT VALID: old v1 rows are not re-checked
    END IF;
  END LOOP;
END $$;

-- One scored run per player per date. player_key ignores case, all spaces and zero-width characters.
DROP INDEX IF EXISTS gauntlet_scores_player_day;
CREATE UNIQUE INDEX IF NOT EXISTS gauntlet_scores_player_day_v2 ON gauntlet_scores (player_key, day);
CREATE INDEX IF NOT EXISTS gauntlet_scores_day ON gauntlet_scores (day);

-- Server-side stamp: flags are computed here and the client cannot set them (or created_at).
CREATE OR REPLACE FUNCTION gauntlet_scores_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE ref INT; n INT;
BEGIN
  NEW.flags := '{}';
  NEW.created_at := NOW();
  -- everyone's best_cost for a date must agree (same seed, same best plan): compare with the most common value so far
  SELECT best_cost INTO ref FROM gauntlet_scores WHERE day = NEW.day AND cardinality(flags) = 0
    GROUP BY best_cost ORDER BY count(*) DESC, best_cost LIMIT 1;
  IF ref IS NOT NULL AND abs(ref - NEW.best_cost) > 0 THEN NEW.flags := array_append(NEW.flags, 'bestcost'::text); END IF;
  -- stars must follow the total (3 / 10 / 25 percent of best)
  -- (the CASE is in parentheses: plpgsql ends an IF condition at the first THEN, so a bare CASE there is a syntax error)
  IF NEW.stars <> (CASE WHEN NEW.total_over <= 0.03 * NEW.best_cost THEN 3 WHEN NEW.total_over <= 0.10 * NEW.best_cost THEN 2
       WHEN NEW.total_over <= 0.25 * NEW.best_cost THEN 1 ELSE 0 END) THEN NEW.flags := array_append(NEW.flags, 'stars'::text); END IF;
  -- implausibly good: our best plan is a strong heuristic, so beating it by a few percent is possible but beating it by 10 percent is not
  IF NEW.total_over < -0.05 * NEW.best_cost THEN NEW.flags := array_append(NEW.flags, 'too_good'::text); END IF;
  -- plan present but empty, or no plan at all on a day that claims a near-perfect score
  IF NEW.plan IS NULL AND NEW.total_over <= 0.03 * NEW.best_cost THEN NEW.flags := array_append(NEW.flags, 'no_plan'::text); END IF;
  -- flood guard: more than 30 inserts in the last minute
  SELECT count(*) INTO n FROM gauntlet_scores WHERE created_at > NOW() - interval '1 minute';
  IF n > 30 THEN RAISE EXCEPTION 'slow down' USING ERRCODE = '54000'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS gauntlet_scores_check_t ON gauntlet_scores;
CREATE TRIGGER gauntlet_scores_check_t BEFORE INSERT ON gauntlet_scores FOR EACH ROW EXECUTE FUNCTION gauntlet_scores_check();

-- Row level security: insert-only for the public key.
ALTER TABLE gauntlet_scores ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "gauntlet read" ON gauntlet_scores;
DROP POLICY IF EXISTS "gauntlet insert" ON gauntlet_scores;
-- Only today's Denver date, exactly: no back-filling yesterday, no solving tomorrow's Daily ahead of time.
-- (The date test lives in the policy because NOW() cannot be part of a CHECK constraint.)
CREATE POLICY "gauntlet insert" ON gauntlet_scores FOR INSERT TO anon, authenticated
  WITH CHECK (mode = 'daily' AND day = (NOW() AT TIME ZONE 'America/Denver')::date);
-- No SELECT, UPDATE or DELETE policy for anon: the table itself cannot be read with the public key.

-- Privileges: anon may insert only these columns (not id, created_at or flags) and nothing else on the table.
REVOKE ALL ON gauntlet_scores FROM anon, authenticated;
GRANT INSERT (player, mode, day, plan_over, curve_over, total_over, pct_over, stars, plan_cost, best_cost, plan, skills, overtime_min, dump_count)
  ON gauntlet_scores TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE gauntlet_scores_id_seq TO anon, authenticated;

-- Safe read view: owner-privileged (it reads the table for the public key), shows only these columns, hides flagged rows.
CREATE OR REPLACE VIEW gauntlet_scores_public AS
  SELECT player, mode, day, plan_over, curve_over, total_over, pct_over, stars, best_cost
  FROM gauntlet_scores WHERE cardinality(flags) = 0;
REVOKE ALL ON gauntlet_scores_public FROM anon, authenticated;
GRANT SELECT ON gauntlet_scores_public TO anon, authenticated;
