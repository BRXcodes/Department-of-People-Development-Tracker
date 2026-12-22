import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { uid } from '../store'
import { KINDS, CATEGORIES, STATUSES, FEEDBACK_MAX, validateFeedback, filterInbox, countNew, statusLabel, feedbackAsText, isMissingTable } from '../feedbackLogic'
import './Feedback.css'

const MINE_KEY = 'fb_mine'
const readMine = () => { try { return JSON.parse(localStorage.getItem(MINE_KEY) || '[]').slice(0, 30) } catch { return [] } }
const savedName = () => { try { return localStorage.getItem('fb_name') || localStorage.getItem('gx_player') || '' } catch { return '' } }
const CODE_KEY = 'gx_mgr_code' // same per-session coach code GauntletManager uses
const readCode = () => { try { return sessionStorage.getItem(CODE_KEY) || '' } catch { return '' } }
const isMissingFn = e => !!e && (e.code === 'PGRST202' || e.code === '42883' || e.status === 404 || /could not find the function|schema cache/i.test(e.message || ''))
const isForbidden = e => !!e && (e.code === '42501' || /forbidden/i.test(e.message || ''))
const when = iso => iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Denver' }) : ''

// Feedback for everyone (no login). Managers also get an inbox. If the table does not exist yet,
// sending shows a "needs setup" note and nothing else in the app is affected.
export default function Feedback({ isManager = false, page = '', onCount }) {
  const [pick, setTab] = useState(isManager ? 'inbox' : 'send')
  const tab = isManager ? pick : 'send'
  return (
    <div className="fb">
      <div className="page-head">
        <div>
          <div className="page-title">Feedback</div>
          <div className="page-sub">Tell us what is broken or what would help. We read every one.</div>
        </div>
      </div>
      {isManager && (
        <div className="fb-seg" role="tablist">
          <button role="tab" aria-selected={tab === 'inbox'} className={tab === 'inbox' ? 'on' : ''} onClick={() => setTab('inbox')}>Inbox</button>
          <button role="tab" aria-selected={tab === 'send'} className={tab === 'send' ? 'on' : ''} onClick={() => setTab('send')}>Send feedback</button>
        </div>
      )}
      {tab === 'send' ? <SendForm page={page} /> : <Inbox onCount={onCount} />}
    </div>
  )
}

function SendForm({ page }) {
  const [kind, setKind] = useState('idea')
  const [category, setCategory] = useState('other')
  const [author, setAuthor] = useState(savedName)
  const [message, setMessage] = useState('')
  const [state, setState] = useState('idle') // idle | sending | sent | setup
  const [error, setError] = useState('')
  const [mine, setMine] = useState([])
  const k = KINDS.find(x => x.key === kind)

  const loadMine = useCallback(async () => {
    const ids = readMine()
    if (!ids.length) { setMine([]); return }
    const { data, error: e } = await supabase.from('app_feedback').select('id, kind, message, status, reply, created_at').in('id', ids).order('created_at', { ascending: false }).limit(5)
    if (e) { if (isMissingTable(e)) setState(s => (s === 'idle' ? 'setup' : s)); return }
    setMine(data || [])
  }, [])
  useEffect(() => { loadMine() }, [loadMine])

  async function submit(e) {
    e.preventDefault()
    const v = validateFeedback({ kind, category, author, message })
    if (!v.ok) { setError(v.error); return }
    setState('sending'); setError('')
    const row = { id: uid(), ...v.value, page: page || null, device: (navigator.userAgent || '').slice(0, 160) }
    const { error: err } = await supabase.from('app_feedback').insert(row)
    if (err) {
      if (isMissingTable(err)) { setState('setup'); return }
      setState('idle'); setError("Didn't send. Your text is still here. Try again.")
      return
    }
    try {
      localStorage.setItem(MINE_KEY, JSON.stringify([row.id, ...readMine()].slice(0, 30)))
      if (v.value.author) localStorage.setItem('fb_name', v.value.author)
    } catch { /* private mode */ }
    setMessage(''); setState('sent'); loadMine()
  }

  if (state === 'setup') return <div className="fb-card"><p className="fb-note">Feedback needs one-time setup before it can send. Ask the owner to run <code>supabase/app_feedback.sql</code>.</p></div>
  if (state === 'sent') {
    return (
      <div className="fb-card fb-thanks" role="status">
        <b>Thanks. We read every one.</b>
        <button type="button" className="btn btn-ghost fb-btn" onClick={() => setState('idle')}>Send another</button>
        <Mine mine={mine} />
      </div>
    )
  }
  return (
    <form className="fb-card" onSubmit={submit}>
      <div className="fb-kinds">
        {KINDS.map(x => <button type="button" key={x.key} className={`fb-kind ${kind === x.key ? 'on' : ''}`} aria-pressed={kind === x.key} onClick={() => setKind(x.key)}>{x.label}</button>)}
      </div>
      <label className="fb-label" htmlFor="fb-cat">Which part?</label>
      <select id="fb-cat" className="fb-input" value={category} onChange={e => setCategory(e.target.value)}>
        {CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
      </select>
      <label className="fb-label" htmlFor="fb-msg">Your message</label>
      <textarea id="fb-msg" className="fb-input fb-text" rows={5} maxLength={FEEDBACK_MAX} placeholder={k.placeholder} value={message} onChange={e => { setMessage(e.target.value); setError('') }} />
      <div className="fb-count">{message.length}/{FEEDBACK_MAX}</div>
      <label className="fb-label" htmlFor="fb-name">Your name (optional)</label>
      <input id="fb-name" className="fb-input" value={author} maxLength={60} onChange={e => setAuthor(e.target.value)} placeholder="Leave blank to stay anonymous" autoComplete="name" />
      {error && <p className="fb-error" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary fb-send" disabled={state === 'sending' || !message.trim()}>{state === 'sending' ? 'Sending...' : 'Send'}</button>
      <Mine mine={mine} />
    </form>
  )
}

function Mine({ mine }) {
  if (!mine.length) return null
  return (
    <div className="fb-mine">
      <div className="fb-label">Your recent feedback</div>
      {mine.map(m => (
        <div key={m.id} className="fb-mine-row">
          <span className={`fb-badge fb-${m.status || 'new'}`}>{statusLabel(m.status)}</span>
          <span className="fb-mine-msg">{m.message}</span>
          {m.reply && <span className="fb-reply">Reply: {m.reply}</span>}
        </div>
      ))}
    </div>
  )
}

function Inbox({ onCount }) {
  const [rows, setRows] = useState(null)
  const [setup, setSetup] = useState(false)
  const [status, setStatus] = useState('open')
  const [kind, setKind] = useState('all')
  const [open, setOpen] = useState(null)
  const [err, setErr] = useState('')
  const [code, setCode] = useState(readCode)
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState(false)
  const saveCode = e => {
    e.preventDefault()
    const c = typed.trim()
    if (!c) return
    try { sessionStorage.setItem(CODE_KEY, c) } catch { /* private mode */ }
    setCode(c); setTyped(''); setWrong(false); setErr('')
  }
  // Returns true when the change was saved. Uses the rpc functions; falls back to direct update/delete only when they do not exist.
  async function write(rpcName, args, fallback) {
    if (!code) { setErr('Enter the coach code to change feedback.'); return false }
    const { error } = await supabase.rpc(rpcName, { p_code: code, ...args })
    if (!error) return true
    if (isForbidden(error)) {
      try { sessionStorage.removeItem(CODE_KEY) } catch { /* ignore */ }
      setCode(''); setWrong(true); setErr('The coach code was not accepted. Enter it again.'); return false
    }
    if (isMissingFn(error)) {
      const { error: e2 } = await fallback()
      if (!e2) return true
      setErr(e2.code === '42501' ? 'Changing feedback needs setup: ask the owner to run supabase/feedback_manager.sql.' : 'Could not save that change.')
      return false
    }
    setErr('Could not save that change.'); return false
  }
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('app_feedback').select('*').order('created_at', { ascending: false }).limit(300)
    if (error) { if (isMissingTable(error)) setSetup(true); else setErr('Could not load feedback.'); setRows([]); return }
    setErr(''); setRows(data || []); onCount?.(countNew(data || []))
  }, [onCount])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => filterInbox(rows || [], { status, kind }), [rows, status, kind])

  async function patch(id, fields) {
    const ok = await write('feedback_set_status', { p_id: id, p_status: fields.status ?? null, p_reply: fields.reply ?? null, p_set_reply: 'reply' in fields }, () => supabase.from('app_feedback').update(fields).eq('id', id))
    if (!ok) return
    setErr('')
    setRows(list => { const n = list.map(r => r.id === id ? { ...r, ...fields } : r); onCount?.(countNew(n)); return n })
  }
  async function remove(id) {
    if (!window.confirm('Delete this feedback?')) return
    const ok = await write('feedback_delete', { p_id: id }, () => supabase.from('app_feedback').delete().eq('id', id))
    if (!ok) return
    setErr('')
    setRows(list => { const n = list.filter(r => r.id !== id); onCount?.(countNew(n)); return n })
  }

  if (setup) return <div className="fb-card"><p className="fb-note">Feedback needs one-time setup. Run <code>supabase/app_feedback.sql</code> in the Supabase SQL editor.</p></div>
  if (rows === null) return <p className="fb-note" role="status">Loading...</p>
  const chips = [['open', 'Open'], ['new', 'New'], ['planned', 'Planned'], ['done', 'Done'], ['all', 'All']]
  return (
    <div>
      <div className="fb-chips">
        {chips.map(([k, l]) => <button key={k} className={`fb-chip ${status === k ? 'on' : ''}`} aria-pressed={status === k} onClick={() => setStatus(k)}>{l}</button>)}
        <span className="fb-gap" />
        {[['all', 'Both'], ['bug', 'Bugs'], ['idea', 'Ideas']].map(([k, l]) => <button key={k} className={`fb-chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}
      </div>
      {!code && (
        <form className="fb-card" onSubmit={saveCode}>
          <label className="fb-label" htmlFor="fb-code">Coach code (needed to change status, reply or delete)</label>
          <div className="fb-reply-row">
            <input id="fb-code" className="fb-input" type="password" autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} />
            <button type="submit" className="btn btn-primary fb-btn" disabled={!typed.trim()}>Save</button>
          </div>
          {wrong && <p className="fb-note">That code was not accepted.</p>}
        </form>
      )}
      {err && <p className="fb-error" role="alert">{err}</p>}
      {shown.length === 0 && <div className="empty-state">Nothing here.</div>}
      {shown.map(r => (
        <div key={r.id} className={`fb-row ${(r.status || 'new') === 'new' ? 'unread' : ''}`}>
          <button type="button" className="fb-row-head" aria-expanded={open === r.id} onClick={() => { setOpen(open === r.id ? null : r.id); if (code && (r.status || 'new') === 'new') patch(r.id, { status: 'seen' }) }}>
            <span className={`fb-badge fb-kindb-${r.kind}`}>{r.kind === 'bug' ? 'Bug' : 'Idea'}</span>
            <span className={`fb-row-msg ${open === r.id ? 'open' : ''}`}>{r.message}</span>
            <span className="fb-row-meta">{r.author || 'Anonymous'} · {r.category || 'other'} · {when(r.created_at)}</span>
          </button>
          {open === r.id && (
            <div className="fb-row-body">
              {r.page && <div className="fb-meta">Screen: {r.page}</div>}
              <label className="fb-label" htmlFor={`st-${r.id}`}>Status</label>
              <select id={`st-${r.id}`} className="fb-input" value={r.status || 'new'} onChange={e => patch(r.id, { status: e.target.value })}>
                {STATUSES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              <ReplyBox row={r} onSave={reply => patch(r.id, { reply: reply || null })} />
              <div className="fb-actions">
                <button type="button" className="btn btn-ghost fb-btn" onClick={() => navigator.clipboard?.writeText(feedbackAsText(r))}>Copy as text</button>
                <button type="button" className="btn btn-ghost fb-btn" onClick={() => remove(r.id)}>Delete</button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function ReplyBox({ row, onSave }) {
  const [v, setV] = useState(row.reply || '')
  return (
    <>
      <label className="fb-label" htmlFor={`rp-${row.id}`}>Reply (they see it on their phone)</label>
      <div className="fb-reply-row">
        <input id={`rp-${row.id}`} className="fb-input" value={v} maxLength={200} onChange={e => setV(e.target.value)} />
        <button type="button" className="btn btn-primary fb-btn" onClick={() => onSave(v.trim())}>Save</button>
      </div>
    </>
  )
}
