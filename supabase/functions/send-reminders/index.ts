// Sends task reminders as real Web Push messages (VAPID-signed, encrypted).
//
// Called every 5 minutes by a Supabase cron job (see README.md). It acts only in the three reminder slots
// (06:00, 12:00, 18:00 Salt Lake time) and sends each person only their own tasks that are dated today,
// carry that slot as reminder_time, and are not checked off yet.
//
// Secrets (supabase secrets set ...): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com),
// CRON_SECRET. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.110.8'
import { denverNow, activeSlot, isAllowedPushEndpoint, secretMatches, planReminders } from './logic.mjs'
import { sendPush } from './webpush.mjs'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// Read every row (PostgREST returns at most 1000 per request).
async function all(build: (from: number, to: number) => any) {
  const rows: any[] = []
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await build(from, from + 999)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < 1000) break
  }
  return rows
}
// "removed_at" exists only after supabase/pd_soft_delete.sql; fall back when it does not.
async function people(supabase: any, table: string) {
  try {
    return await all((a, b) => supabase.from(table).select('id, name').is('removed_at', null).order('id').range(a, b))
  } catch (_e) {
    return await all((a, b) => supabase.from(table).select('id, name').order('id').range(a, b))
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  if (!secretMatches(req.headers.get('x-cron-secret') ?? '', Deno.env.get('CRON_SECRET') ?? '')) {
    return json({ error: 'unauthorized' }, 401)
  }
  try {
    let opts: { slot?: string; dry_run?: boolean } = {}
    try { opts = await req.json() } catch (_e) { /* empty body is fine */ }
    const now = denverNow()
    const slot = opts.slot && /^\d\d:\d\d$/.test(opts.slot) ? opts.slot : activeSlot(now)
    if (!slot) return json({ message: 'No reminder slot active now', denver: `${now.day} ${now.hhmm}` })

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const tasks = await all((a, b) => supabase.from('tasks').select('id, name, description, member_id, days').eq('reminder_time', slot).contains('days', [now.day]).order('id').range(a, b))
    if (!tasks.length) return json({ message: 'No tasks to remind', slot, day: now.day })

    const taskIds = tasks.map((t: any) => t.id)
    const done = new Set<string>()
    for (let i = 0; i < taskIds.length; i += 100) {
      const { data, error } = await supabase.from('completions').select('task_id').eq('day', now.day).eq('status', 'done').in('task_id', taskIds.slice(i, i + 100))
      if (error) throw error
      for (const c of data || []) done.add(c.task_id)
    }
    const boardMembers = await people(supabase, 'members')
    const attMembers = await people(supabase, 'attendance_members')
    const subs = await all((a, b) => supabase.from('push_subscriptions').select('id, member_id, att_id, subscription').order('id').range(a, b))
      .catch(async () => await all((a, b) => supabase.from('push_subscriptions').select('id, member_id, subscription').order('id').range(a, b)))

    const { sends, unmatched } = planReminders({ tasks, done, boardMembers, attMembers, subs })
    if (opts.dry_run) return json({ dry_run: true, slot, day: now.day, tasks: tasks.length, would_send: sends.length, unmatched })

    const vapid = {
      subject: Deno.env.get('VAPID_SUBJECT') ?? '',
      publicKey: Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
      privateKey: Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
    }
    if (!vapid.subject || !vapid.publicKey || !vapid.privateKey) return json({ error: 'VAPID secrets are not set' }, 500)
    if (!/^(mailto:|https:\/\/)/.test(vapid.subject)) return json({ error: 'VAPID_SUBJECT must start with mailto: or https://' }, 500)

    let sent = 0, gone = 0, skipped = 0, failed = 0
    const dead: string[] = []
    for (const { sub, payload } of sends) {
      const endpoint = sub.subscription?.endpoint
      if (!isAllowedPushEndpoint(endpoint)) { skipped++; console.warn('skipped subscription with a disallowed endpoint', sub.id); continue }
      try {
        const { status } = await sendPush({ subscription: sub.subscription, payload: JSON.stringify(payload), vapid })
        if (status >= 200 && status < 300) sent++
        else if (status === 404 || status === 410) { gone++; dead.push(sub.id) }
        else { failed++; console.error('push service answered', status, 'for', sub.id) }
      } catch (e) {
        failed++
        console.error('push failed for', sub.id, (e as Error).message)
      }
    }
    if (dead.length) await supabase.from('push_subscriptions').delete().in('id', dead)
    return json({ slot, day: now.day, sent, gone, skipped, failed, unmatched })
  } catch (error) {
    console.error(error)
    return json({ error: 'reminder run failed' }, 500)
  }
})
