import React from 'react'
import './BottomNav.css'

const ICONS = {
  people: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  tasks: <><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></>,
  fleet: <><rect x="1" y="6" width="14" height="11" rx="1" /><path d="M15 9h4l3 4v4h-7z" /><circle cx="6" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></>,
  planning: <><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>,
  eod: <><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></>,
  leaderboard: <><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></>,
  attendance: <><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /><path d="m9 16 2 2 4-4" /></>,
  gauntlet: <><path d="M5 21V4" /><path d="M5 4h13l-3 4 3 4H5" /></>,
  feedback: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  shop: <><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.7-.7-2.5z" /></>,
  safety: <path d="M12 2 4 5v6c0 5 3.4 9.3 8 11 4.6-1.7 8-6 8-11V5z" />,
  more: <><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></>,
}
export const NavIcon = ({ name, size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name] || ICONS.more}</svg>
)

// Phone-only tab bar (hidden above 900px by CSS). Items come from nav.js bottomItems().
export default function BottomNav({ items, activeKey, onGo, badges = {} }) {
  return (
    <nav className="bottom-nav" aria-label="Main">
      {items.map(it => (
        <button
          key={it.key}
          type="button"
          className={`bn-item ${activeKey === it.key ? 'active' : ''}`}
          aria-current={activeKey === it.key ? 'page' : undefined}
          onClick={() => onGo(it)}
        >
          <span className="bn-ico"><NavIcon name={it.icon} />{badges[it.key] > 0 && <b className="bn-badge" aria-label={`${badges[it.key]} new`}>{badges[it.key] > 9 ? '9+' : badges[it.key]}</b>}</span>
          <span className="bn-label">{it.label}</span>
        </button>
      ))}
    </nav>
  )
}
