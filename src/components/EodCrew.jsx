import React, { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { activeRows } from '../softDelete'
import { saveCrew } from '../eodData'
import { getMyName } from '../fleetData'
import { togglePerson, crewNames, elsewhere, MAX_CREW } from '../eodCrewLogic'
import { denverToday } from '../dates'
// Managers: who is in this truck today. Names come from the Attendance roster.
let rosterCache = null
async function loadRoster() {
  if (rosterCache) return rosterCache
  const { data, error } = await activeRows('attendance_members', f => { const q = supabase.from('attendance_members').select('id,name'); return (f ? q.is('removed_at', null) : q).order('name') })
  if (error) throw new Error(error.message)
  rosterCache = (data || []).map(m => m.name).filter(Boolean)
  return rosterCache
}
export default function EodCrew({ truck, rows, onSaved }) {
  const day = denverToday()
  const mine = rows.find(r => r.truck_id === truck.id && r.day === day)
  const [roster, setRoster] = useState(null)
  const [pick, setPick] = useState(crewNames(mine))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { loadRoster().then(setRoster).catch(e => setErr(e.message)) }, [])
  const other = elsewhere(rows, truck.id, day)
  const dirty = pick.join('|') !== crewNames(mine).join('|')
  async function save() {
    setBusy(true); setErr('')
    try {
      const saved = await saveCrew({ day, truck_id: truck.id, truck_name: truck.name, people: pick, set_by: getMyName() || 'Manager', set_at: new Date().toISOString() })
      onSaved(saved)
    } catch (e) {
      setErr(e.missingTable ? 'Crew tracking needs one-time setup (run supabase/eod_crew.sql).' : `Couldn't save: ${e.message}`)
    }
    setBusy(false)
  }
  return (
    <section className="eod-crew" aria-label={`Who is in ${truck.name} today`}>
      <h3 className="eod-crew-h">Who's in {truck.name} today</h3>
      {!roster && !err && <p className="eod-note">Loading people…</p>}
      {roster && (
        <div className="eod-crew-chips">
          {roster.map(n => {
            const on = pick.some(p => p.toLowerCase() === n.toLowerCase())
            const el = other[n.toLowerCase()]
            return <button key={n} type="button" className={'eod-crew-chip' + (on ? ' is-on' : '')} aria-pressed={on} onClick={() => setPick(p => togglePerson(p, n))}>{n}{el && !on ? <small> · {el}</small> : null}</button>
          })}
        </div>
      )}
      <p className="eod-crew-hint">Up to {MAX_CREW} people. Saved for today only.</p>
      {err && <p className="eod-flag block bad" role="alert">{err}</p>}
      <button type="button" className="btn btn-primary eod-update-open" disabled={busy || !dirty} onClick={save}>{busy ? 'Saving…' : pick.length ? 'Save crew' : 'Clear crew'}</button>
    </section>
  )
}
