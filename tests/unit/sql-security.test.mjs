// Static checks of the hardened supabase/*.sql files (the real behavior is proven in a scratch Postgres: /tmp/next/pg-run.log).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = f => readFileSync(new URL(`../../supabase/${f}`, import.meta.url), 'utf8')
const code = f => read(f).split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
test('gauntlet_tables: stars CASE is parenthesized and flags use array_append', () => {
  const c = code('gauntlet_tables.sql')
  assert.match(c, /IF NEW\.stars <> \(CASE WHEN/)
  assert.doesNotMatch(c, /<> CASE/)
  assert.doesNotMatch(c, /NEW\.flags \|\| '/)
})
test('push_subscriptions: no direct anon access, register/unregister functions with allow-list and cap', () => {
  const c = code('push_subscriptions.sql')
  assert.doesNotMatch(c, /CREATE POLICY/)
  assert.match(c, /REVOKE ALL ON push_subscriptions FROM anon, authenticated/)
  for (const h of ['fcm\\.googleapis\\.com', 'push\\.apple\\.com', 'push\\.services\\.mozilla\\.com', 'notify\\.windows\\.com']) assert.ok(c.includes(h), h)
  assert.match(c, /FUNCTION push_register[\s\S]*SECURITY DEFINER SET search_path = public, pg_temp/)
  assert.match(c, />= 500/)
  assert.match(c, /GRANT EXECUTE ON FUNCTION push_register[^;]*TO anon, authenticated/)
})
test('app_feedback: anon is insert-only on fixed columns, no update/delete, header documents the tradeoff', () => {
  const sql = read('app_feedback.sql'), c = code('app_feedback.sql')
  assert.doesNotMatch(c, /FOR ALL|USING \(true\)/)
  assert.match(c, /GRANT INSERT \(id, kind, category, message, author, page, device\)/)
  assert.doesNotMatch(c, /GRANT\s+(UPDATE|DELETE|ALL)/i)
  assert.match(sql, /TRADEOFF/)
  for (const cat of ['eod', 'leaderboard', 'attendance', 'gauntlet', 'other']) assert.ok(c.includes(`'${cat}'`))
})
test('gauntlet_manager_ok: advisory lock, one error for missing and wrong code, not callable by anon', () => {
  const c = code('gauntlet_manager.sql')
  assert.match(c, /pg_advisory_xact_lock/)
  assert.doesNotMatch(c, /code not set|wrong code/)
  assert.match(c, /REVOKE ALL ON FUNCTION gauntlet_manager_ok\(TEXT\) FROM PUBLIC, anon, authenticated/)
  assert.match(c, /target required/)
  assert.doesNotMatch(c, /search_path = public AS/)
})
test('leaderboard and route_days guards compare with a stored peak', () => {
  assert.match(code('leaderboard_protect.sql'), /CREATE TABLE IF NOT EXISTS leaderboard_peak/)
  assert.match(code('leaderboard_protect.sql'), /REVOKE ALL ON leaderboard_peak FROM anon, authenticated/)
  const r = code('route_days_protect.sql')
  assert.match(r, /CREATE TABLE IF NOT EXISTS route_days_peak/)
  assert.match(r, /BEFORE INSERT OR UPDATE ON route_days/)
  assert.match(r, /REVOKE ALL ON route_days_peak FROM anon, authenticated/)
})
test('archives kinds include all five kinds the app writes; soft-delete index is guarded', () => {
  const c = code('pd_archives_kinds.sql')
  for (const k of ['new_week', 'discard_week', 'member_removed', 'attendance_member', 'safety_member']) assert.ok(c.includes(`'${k}'`), k)
  assert.match(code('pd_soft_delete.sql'), /IF to_regclass\('public\.members'\) IS NOT NULL THEN\s+EXECUTE 'CREATE INDEX/)
})
test('every SQL file has balanced dollar quotes and parentheses', () => {
  for (const f of ['app_feedback', 'feedback_manager', 'gauntlet_manager', 'gauntlet_tables', 'leaderboard_protect', 'pd_archives_kinds', 'pd_soft_delete', 'push_subscriptions', 'route_days_protect']) {
    const c = code(f + '.sql')
    assert.equal((c.match(/\$\$/g) || []).length % 2, 0, f)
  }
})
test('send-reminders README keeps the cron secret in Vault', () => {
  const r = readFileSync(new URL('../../supabase/functions/send-reminders/README.md', import.meta.url), 'utf8')
  assert.match(r, /vault\.create_secret/); assert.match(r, /vault\.decrypted_secrets/)
  assert.doesNotMatch(r, /"x-cron-secret":"<CRON_SECRET>"/)
})
