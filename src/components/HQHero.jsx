import React, { useEffect, useState } from 'react'

// Animate a number from 0 to `value` once, ~600ms. Respects reduced motion.
export function useCountUp(value, ms = 650) {
  const [n, setN] = useState(0)
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce || value === 0) { setN(value); return }
    let raf
    const start = performance.now()
    const tick = now => {
      const t = Math.min(1, (now - start) / ms)
      const eased = 1 - Math.pow(1 - t, 3)
      setN(Math.round(value * eased))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return n
}

function CountUp({ value }) {
  return <>{useCountUp(value)}</>
}

// Segmented ring: green / yellow / red share of the team.
function HealthRing({ green, yellow, red }) {
  const total = Math.max(1, green + yellow + red)
  const pct = Math.round((green / total) * 100)
  const shown = useCountUp(pct, 900)
  const r = 54
  const c = 2 * Math.PI * r
  const segs = [
    { v: green, color: 'var(--ok)' },
    { v: yellow, color: 'var(--warn)' },
    { v: red, color: 'var(--bad)' },
  ]
  let offset = 0
  return (
    <div className="hero-ring" role="img" aria-label={`${pct}% of the team in good standing`}>
      <svg width="140" height="140" viewBox="0 0 140 140">
        <defs>
          <filter id="ringGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <circle cx="70" cy="70" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="12" />
        <g transform="rotate(-90 70 70)" filter="url(#ringGlow)">
          {segs.map((s, i) => {
            const len = (s.v / total) * c
            const el = s.v > 0 && (
              <circle
                key={i}
                className="hero-ring-seg"
                cx="70" cy="70" r={r} fill="none"
                stroke={s.color} strokeWidth="12" strokeLinecap="butt"
                strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
                strokeDashoffset={-offset}
                style={{ animationDelay: `${i * 0.12}s` }}
              />
            )
            offset += len
            return el
          })}
        </g>
      </svg>
      <div className="hero-ring-center">
        <span className="hero-ring-pct">{shown}%</span>
        <span className="hero-ring-label">good standing</span>
      </div>
    </div>
  )
}

function greeting() {
  const h = new Date().getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

export default function HQHero({ stats, actionCount, followUpsDue, showInsights, onToggleInsights }) {
  const headline =
    actionCount === 0
      ? 'Nothing needs you today. The team is in good shape.'
      : `${actionCount} ${actionCount === 1 ? 'person needs' : 'people need'} your attention today${followUpsDue ? `, ${followUpsDue} follow-up${followUpsDue === 1 ? '' : 's'} due` : ''}.`

  return (
    <section className="hero">
      <div className="hero-glow" aria-hidden="true" />
      <div className="hero-text">
        <span className="hero-eyebrow">
          Team HQ · {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        </span>
        <h2 className="hero-title">{greeting()}.</h2>
        <p className="hero-headline">{headline}</p>
        <div className="hero-mini">
          <span><strong><CountUp value={stats.total} /></strong> people</span>
          <span className="hero-dot" />
          <span><strong><CountUp value={stats.coaching} /></strong> open coaching</span>
          <span className="hero-dot" />
          <span><strong><CountUp value={stats.patterns} /></strong> patterns</span>
        </div>
        <button className={`hero-btn ${showInsights ? 'active' : ''}`} onClick={onToggleInsights}>
          {showInsights ? 'Hide insights' : 'Show insights'}
        </button>
      </div>
      <HealthRing green={stats.green} yellow={stats.yellow} red={stats.red} />
    </section>
  )
}

export { CountUp }
