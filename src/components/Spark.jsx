import React from 'react'

// Tiny bar chart. buckets = [{label, count}]
export default function Spark({ buckets, height = 22, color = 'var(--blue-accent)' }) {
  const max = Math.max(1, ...buckets.map(b => b.count))
  const w = 5
  const gap = 3
  const width = buckets.length * (w + gap) - gap
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={buckets.map(b => `${b.label}: ${b.count}`).join(', ')}
    >
      {buckets.map((b, i) => {
        const h = b.count === 0 ? 2 : Math.max(4, (b.count / max) * height)
        return (
          <rect
            key={b.label + i}
            x={i * (w + gap)}
            y={height - h}
            width={w}
            height={h}
            rx={1.5}
            fill={b.count === 0 ? 'var(--gray-300)' : color}
          >
            <title>{`${b.label}: ${b.count}`}</title>
          </rect>
        )
      })}
    </svg>
  )
}
