-- The Gauntlet (operator training game): one scored Daily result per player per day.
-- Run in the Supabase SQL editor. If the table is missing the game still works; scores just aren't saved.
-- Scores are minutes over the best plan (lower is better; negative means the player beat our best plan).
CREATE TABLE IF NOT EXISTS gauntlet_scores (
  id BIGSERIAL PRIMARY KEY,
  player TEXT NOT NULL CHECK (char_length(btrim(player)) BETWEEN 1 AND 40),
  mode TEXT NOT NULL DEFAULT 'daily' CHECK (mode = 'daily'),
  day DATE NOT NULL,                       -- the Mountain-time date of the Daily
  plan_over INT NOT NULL CHECK (plan_over BETWEEN -1000 AND 10000),
  curve_over INT NOT NULL CHECK (curve_over BETWEEN -1000 AND 10000),
  total_over INT NOT NULL CHECK (total_over BETWEEN -2000 AND 20000),
  stars INT NOT NULL CHECK (stars BETWEEN 0 AND 3),
  plan_cost INT NOT NULL CHECK (plan_cost BETWEEN 0 AND 10000),   -- player's planning cost, minutes
  best_cost INT NOT NULL CHECK (best_cost BETWEEN 0 AND 10000),   -- our best planning cost, minutes
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (total_over = plan_over + curve_over)
);
-- One scored attempt per player per day (names compared ignoring case). A second insert fails with 23505.
CREATE UNIQUE INDEX IF NOT EXISTS gauntlet_scores_player_day ON gauntlet_scores (lower(btrim(player)), day);
CREATE INDEX IF NOT EXISTS gauntlet_scores_day ON gauntlet_scores (day);
ALTER TABLE gauntlet_scores ENABLE ROW LEVEL SECURITY;
-- Least privilege: the public key can read and add scores, but not change or delete them.
DROP POLICY IF EXISTS "gauntlet read" ON gauntlet_scores;
DROP POLICY IF EXISTS "gauntlet insert" ON gauntlet_scores;
CREATE POLICY "gauntlet read" ON gauntlet_scores FOR SELECT USING (true);
-- Only today's Daily (give or take a day for time zones), so old days can't be back-filled.
-- (The date test lives in the policy, not a CHECK, because NOW() isn't allowed to be part of a stored constraint.)
CREATE POLICY "gauntlet insert" ON gauntlet_scores FOR INSERT
  WITH CHECK (day BETWEEN ((NOW() AT TIME ZONE 'America/Denver')::date - 1) AND ((NOW() AT TIME ZONE 'America/Denver')::date + 1));
