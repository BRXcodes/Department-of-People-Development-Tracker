import React, { useMemo } from 'react'
import { monthlyTakeaway, weekdayTakeaway, topTakeaway } from '../hqInsights'
import { monthlyBuckets, weekdayBuckets, daysSince } from '../hqLogic'

function Bars({ data, color }) {
  const max = Math.max(1, ...data.map(d => d.count))
  return (
    <div className="ins-bars">
      {data.map(d => (
        <div key={d.label} className="ins-bar-col" title={`${d.label}: ${d.count}`}>
          <span className="ins-bar-num">{d.count || ''}</span>
          <div className="ins-bar-track">
            <div className="ins-bar" style={{ height: `${(d.count / max) * 100}%`, background: color }} />
          </div>
          <span className="ins-bar-label">{d.label}</span>
        </div>
      ))}
    </div>
  )
}

export default function Insights({ employees, attIncidents, safetyIncidents }) {
  const data = useMemo(() => {
    const all = [...attIncidents, ...safetyIncidents]
    const nameById = Object.fromEntries(employees.map(e => [e.id, e.name]))
    // Safety incidents can be keyed by a different id than attendance; map through safetyId.
    for (const e of employees) if (e.safetyId) nameById[e.safetyId] = e.name

    const last90 = all.filter(i => daysSince(i.date) <= 90)
    const perPerson = {}
    for (const i of last90) {
      const n = nameById[i.employee_id]
      if (n) perPerson[n] = (perPerson[n] || 0) + 1
    }
    const top = Object.entries(perPerson).sort((a, b) => b[1] - a[1]).slice(0, 5)

    return {
      monthly: monthlyBuckets(all, 6),
      weekday: weekdayBuckets(attIncidents.filter(i => daysSince(i.date) <= 180)),
      top,
      total90: last90.length,
      clean: employees.filter(e => e.streak === Infinity || e.streak >= 90).length,
    }
  }, [employees, attIncidents, safetyIncidents])

  return (
    <div className="ins">
      <div className="ins-card">
        <h4>Incidents per month</h4>
        <Bars data={data.monthly} color="var(--blue-accent)" />
        <p className="ins-take">{monthlyTakeaway(data.monthly)}</p>
        <p className="ins-foot">Attendance and safety combined, last 6 months</p>
      </div>
      <div className="ins-card">
        <h4>Attendance by weekday</h4>
        <Bars data={data.weekday} color="#F97316" />
        <p className="ins-take">{weekdayTakeaway(data.weekday)}</p>
        <p className="ins-foot">Last 180 days</p>
      </div>
      <div className="ins-card">
        <h4>Most incidents, last 90 days</h4>
        {data.top.length === 0 ? (
          <p className="ins-foot">No incidents in the last 90 days.</p>
        ) : (
          <ol className="ins-top">
            {data.top.map(([name, n]) => (
              <li key={name}><span>{name}</span><strong>{n}</strong></li>
            ))}
          </ol>
        )}
        <p className="ins-take">{topTakeaway(data.top, data.total90)}</p>
        <p className="ins-foot">{data.total90} total · {data.clean} people clean for 90+ days</p>
      </div>
    </div>
  )
}
