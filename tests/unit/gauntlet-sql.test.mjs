// Static check of supabase/gauntlet_tables.sql (no database needed): the hardening clauses must stay in the file.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const sql = readFileSync(new URL('../../supabase/gauntlet_tables.sql', import.meta.url), 'utf8')
const code = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
test('gauntlet SQL v2 has the required hardening clauses', () => {
  for (const re of [
    /player_key TEXT\s+GENERATED ALWAYS AS/i, /CREATE UNIQUE INDEX IF NOT EXISTS gauntlet_scores_player_day_v2 ON gauntlet_scores \(player_key, day\)/,
    /day = \(NOW\(\) AT TIME ZONE 'America\/Denver'\)::date/, /gs_pct_range.*BETWEEN 0 AND 25/, /gs_name_chars/, /gs_best_range/, /gs_overtime/, /gs_dumps/,
    /ADD COLUMN IF NOT EXISTS plan JSONB/, /skills TEXT\[\]/, /overtime_min INT/, /dump_count INT/, /flags TEXT\[\]/,
    /CREATE TRIGGER gauntlet_scores_check_t BEFORE INSERT/, /too_good/, /ENABLE ROW LEVEL SECURITY/, /FOR INSERT/,
    /CREATE OR REPLACE VIEW gauntlet_scores_public/, /GRANT SELECT ON gauntlet_scores_public/, /REVOKE ALL ON gauntlet_scores FROM anon/,
  ]) assert.match(code, re)
})
test('gauntlet SQL v2 gives anon no update, delete or table select, and hides created_at', () => {
  assert.doesNotMatch(code, /FOR (UPDATE|DELETE|ALL|SELECT)/i)
  assert.doesNotMatch(code, /GRANT\s+(UPDATE|DELETE|ALL|SELECT)[^;]*ON gauntlet_scores\s+TO/i)
  const view = code.slice(code.indexOf('CREATE OR REPLACE VIEW'), code.indexOf('REVOKE ALL ON gauntlet_scores_public'))
  const cols = view.slice(view.indexOf('SELECT'), view.indexOf('FROM'))
  assert.doesNotMatch(cols, /created_at|flags|\bplan\b/)
  assert.match(view, /cardinality\(flags\) = 0/)
})
test('gauntlet SQL v2 is idempotent and documented', () => {
  assert.doesNotMatch(code, /CREATE TABLE gauntlet_scores/)
  assert.doesNotMatch(code, /CREATE POLICY[^;]*;\s*CREATE POLICY[^;]*"gauntlet insert"/)
  assert.match(code, /DROP POLICY IF EXISTS "gauntlet insert"/)
  assert.match(code, /DROP TRIGGER IF EXISTS gauntlet_scores_check_t/)
  assert.match(sql, /HOW TO RUN/); assert.match(sql, /HOW TO RETIRE CHEATS/)
  assert.equal((code.match(/\$\$/g) || []).length % 2, 0)   // dollar quotes balanced
  assert.equal((code.match(/\(/g) || []).length, (code.match(/\)/g) || []).length)
})
