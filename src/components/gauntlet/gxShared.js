import { useEffect, useState } from 'react'
// Small helpers shared by the Gauntlet play components.
export const TEAM_COLORS = ['#5B5BF7', '#06B6D4', '#F59E0B', '#10B981', '#F43F5E', '#7C3AED']
export const TEAM_SHAPES = ['circle', 'square', 'triangle', 'hex']
export const teamIndex = (scenario, teamId) => Math.max(0, scenario.teams.findIndex(t => t.id === teamId))
export const teamColor = (scenario, teamId) => TEAM_COLORS[teamIndex(scenario, teamId) % TEAM_COLORS.length]
export const teamShape = (scenario, teamId) => TEAM_SHAPES[teamIndex(scenario, teamId) % TEAM_SHAPES.length]
export const teamCode = team => 'T' + String(team.id).replace(/^\D+/, '')
export const jobById = (scenario, id) => scenario.jobs.find(j => j.id === id)
/** 219 -> "3h 39m"; 45 -> "45 min" */
export function hm(min) {
  const m = Math.round(Math.abs(min))
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`
}
export const signed = n => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0')
/** "Dump (West Valley City)", "Dump mid-job (West Valley City)": one wording for every dump stop. */
export const dumpLabel = s => `Dump${s.midJob ? ' mid-job' : ''} (${s.city})`
export const jobLabel = j => `${j.city} ${j.sizeLabel}${j.type === 'commercial' ? ' commercial' : ''}`

/** True from 1100px up (desktop layout). */
export function useWide() {
  const q = '(min-width: 1100px)'
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    on()
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}
