import React, { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { restoreRows } from '../softDelete'
// Managers: people removed earlier (soft delete) with a Restore button. Hidden when none, or when the removed_at column is not there yet.
export default function RemovedPeople({ table, reloadKey, onRestored }) {
  const [rows, setRows] = useState([])
  const [open, setOpen] = useState(false)
  const [err, setErr] = useState(null)
  useEffect(() => {
    let dead = false
    supabase.from(table).select('id, name').not('removed_at', 'is', null).order('name')
      .then(({ data, error }) => { if (!dead && !error) setRows(data || []) }, () => {})
    return () => { dead = true }
  }, [table, reloadKey])
  if (!rows.length) return null
  async function restore(p) {
    const { error } = await restoreRows(supabase, table, [p.id])
    if (error) { setErr(`Couldn't restore ${p.name}. Check your connection and try again.`); return }
    setErr(null)
    setRows(r => r.filter(x => x.id !== p.id))
    onRestored?.(p)
  }
  return (
    <div className="removed-people">
      <button type="button" className="btn-cancel" aria-expanded={open} onClick={() => setOpen(o => !o)} style={{ minHeight: 44 }}>
        Removed earlier ({rows.length})
      </button>
      {open && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0' }}>
          {rows.map(p => (
            <li key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
              <span>{p.name}</span>
              <button type="button" className="btn-confirm" style={{ minHeight: 44 }} onClick={() => restore(p)}>Restore</button>
            </li>
          ))}
        </ul>
      )}
      {err && <p role="alert">{err}</p>}
    </div>
  )
}
