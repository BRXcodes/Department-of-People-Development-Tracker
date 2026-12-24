import { PGlite } from '@electric-sql/pglite'
import fs from 'fs'
const db = new PGlite()
await db.exec(`DO $$ BEGIN CREATE ROLE anon; CREATE ROLE authenticated; EXCEPTION WHEN others THEN END $$;`)
const sql = fs.readFileSync('/Users/brx/DoPD project/team-manager/supabase/gauntlet_tables.sql','utf8')
for (const i of [1,2]) { try { await db.exec(sql); console.log('run', i, 'ok') } catch (e) { console.log('run', i, 'ERR', e.message) } }
console.log((await db.query(`select count(*) from gauntlet_scores`)).rows)
