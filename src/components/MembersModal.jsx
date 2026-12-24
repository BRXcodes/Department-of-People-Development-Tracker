import React, { useEffect, useMemo, useState } from 'react'
import { uid } from '../store'
import { supabase } from '../supabase'
import { removalSummary, blankExisting } from '../membersLogic'
import './Modal.css'
const COLORS = ['#003DA5','#0055C8','#1A6FD4','#4CAF50','#388E3C','#1565C0','#2E7D32','#0D47A1','#26A69A','#7B1FA2']
// members: the team's current members. tasks (optional): so we can say how many tasks go with a removed person.
// teamId (optional): defaults to the team of the first member. onRestored (optional): called after "Restore".
export default function MembersModal({ members, tasks = [], teamId, onSave, onRestored, onClose }) {
  const [list, setList] = useState(members.map(m => ({ ...m })))
  const [error, setError] = useState(null)
  const [restorable, setRestorable] = useState([])
  const [restored, setRestored] = useState(null)
  const originalIds = useMemo(() => new Set(members.map(m => m.id)), [members])
  const team = teamId || members[0]?.team_id
  // Soft-removed people (supabase/pd_soft_delete.sql). If the column isn't there yet, this section stays hidden.
  useEffect(() => {
    if (!team) return
    let dead = false
    supabase.from('members').select('id, name, color').eq('team_id', team).not('removed_at', 'is', null).order('name')
      .then(({ data, error: e }) => { if (!dead && !e) setRestorable(data || []) })
    return () => { dead = true }
  }, [team])
  function updateName(id, name) {
    setError(null)
    setList(l => l.map(m => m.id === id ? { ...m, name } : m))
  }
  function updateColor(id, color) {
    setList(l => l.map(m => m.id === id ? { ...m, color } : m))
  }
  function addMember() {
    setList(l => [...l, { id: uid(), name: '', color: COLORS[l.length % COLORS.length] }])
  }
  // Marking is reversible until Save: the row stays, struck through, with Undo.
  function toggleRemove(id) {
    setError(null)
    setList(l => l.flatMap(m => {
      if (m.id !== id) return [m]
      if (!originalIds.has(id)) return [] // a row added just now: nothing to undo
      return [{ ...m, _removed: !m._removed }]
    }))
  }
  const removing = removalSummary(list.filter(m => m._removed), tasks)
  async function handleSave() {
    const blank = blankExisting(list, originalIds)
    if (blank.length) { setError('Give every member a name, or tap ✕ to remove them. A blank name would remove them.'); return }
    const kept = list.filter(m => !m._removed && m.name.trim())
    await onSave(kept.map(({ _removed, ...m }) => ({ ...m, name: m.name.trim() })))
    onClose()
  }
  async function restore(m) {
    const { error: e } = await supabase.from('members').update({ removed_at: null }).eq('id', m.id)
    if (e) { setError(`Couldn't restore ${m.name}. Check your connection and try again.`); return }
    setRestorable(r => r.filter(x => x.id !== m.id))
    setRestored(m.name)
    onRestored?.(m)
  }
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Team Members</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">
          {list.map((member, i) => (
            <div key={member.id} className={`member-row ${member._removed ? 'is-removed' : ''}`}>
              <div className="color-swatch" style={{ background: member.color }} />
              <input
                className="field-input member-name-input"
                value={member.name}
                onChange={e => updateName(member.id, e.target.value)}
                placeholder={`Member ${i + 1}`}
                disabled={member._removed}
              />
              <select
                className="color-select"
                value={member.color}
                onChange={e => updateColor(member.id, e.target.value)}
                aria-label="Pick color"
                disabled={member._removed}
              >
                {COLORS.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              {member._removed
                ? <button className="remove-btn undo" onClick={() => toggleRemove(member.id)}>Undo</button>
                : <button className="remove-btn" onClick={() => toggleRemove(member.id)} aria-label={`Remove ${member.name || 'member'}`}>✕</button>}
            </div>
          ))}
          <button className="add-member-btn" onClick={addMember}>+ Add Member</button>
          {removing.length > 0 && (
            <p className="member-warn">
              Will be removed on Save: {removing.map(r => `${r.name || 'unnamed'}${r.tasks ? ` (${r.tasks} task${r.tasks === 1 ? '' : 's'})` : ''}`).join(', ')}. We try to save a backup copy first and ask you if that fails.
            </p>
          )}
          {error && <p className="error-msg">{error}</p>}
          {restorable.length > 0 && (
            <div className="member-restore">
              <span className="member-restore-title">Removed earlier</span>
              {restorable.map(m => (
                <div key={m.id} className="member-row">
                  <span className="member-restore-name">{m.name}</span>
                  <button className="remove-btn undo" onClick={() => restore(m)}>Restore</button>
                </div>
              ))}
            </div>
          )}
          {restored && <p className="member-warn">{restored} is restored. {onRestored ? '' : 'Reload the page to see them.'}</p>}
        </div>
        <div className="modal-footer">
          <button className="btn-cancel" onClick={onClose}>Cancel</button>
          <button className="btn-confirm" onClick={handleSave}>Save Team</button>
        </div>
      </div>
    </div>
  )
}
