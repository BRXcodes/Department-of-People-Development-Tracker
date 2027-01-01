// Navigation rules shared by App, Header and Palette. Pure, no React.
// URL format (hash): #/<view>  or  #/hq/profile/<id>. Legacy #eod=17 and #truck=17 links still work.

export const OPERATOR_VIEWS = ['sod', 'eod', 'leaderboard', 'attendance', 'gauntlet', 'feedback']
export const FLEET_VIEWS = ['dashboard', 'daily', 'sod', 'eod', 'fuel', 'shop', 'safety', 'feedback']
export const MANAGER_VIEWS = ['hq', 'dashboard', 'daily', 'attendance', 'leaderboard', 'pd', 'scenarios', 'dayplan', 'slc', 'shop', 'loco', 'sod', 'eod', 'fuel', 'safety', 'gauntlet', 'feedback']

// Views that never need the teams/members/tasks board, so they can show before it loads.
export const BOARD_FREE_VIEWS = ['sod', 'attendance', 'leaderboard', 'gauntlet', 'feedback', 'slc', 'shop', 'loco', 'safety', 'engine']

export function roleOf({ isManager = false, fleetOnly = false, isEngine = false } = {}) {
  return { isManager, fleetOnly, isEngine }
}

export function allowedViews(role) {
  const { isManager, fleetOnly, isEngine } = roleOf(role)
  if (isManager && fleetOnly) return FLEET_VIEWS
  if (isManager) return isEngine ? [...MANAGER_VIEWS, 'engine'] : MANAGER_VIEWS
  return isEngine ? [...OPERATOR_VIEWS, 'engine'] : OPERATOR_VIEWS
}

export function defaultView(role) {
  const { isManager, fleetOnly } = roleOf(role)
  if (isManager && fleetOnly) return 'dashboard'
  return 'eod' // End of Day is the page used most, for managers too
}

const VIEW_RE = /^[a-z]+$/

/** '#/hq/profile/abc' -> { view: 'hq', profileId: 'abc' }. Returns null when the hash is not an app route. */
export function parseHash(hash = '') {
  const h = String(hash || '')
  const m = h.match(/^#\/([^?]*)/)
  if (m) {
    const parts = m[1].split('/').filter(Boolean)
    if (!parts.length || !VIEW_RE.test(parts[0])) return null
    const route = { view: parts[0], profileId: null }
    if (parts[0] === 'hq' && parts[1] === 'profile' && parts[2]) {
      try { route.profileId = decodeURIComponent(parts[2]) } catch { route.profileId = parts[2] }
    }
    return route
  }
  if (/[#&]eod=\d+/.test(h)) return { view: 'eod', profileId: null, legacy: 'eod' }
  if (/[#&]truck=\d+/.test(h)) return { view: 'dashboard', profileId: null, legacy: 'truck' }
  return null
}

export function buildHash(route) {
  if (!route || !route.view) return '#/'
  return `#/${route.view}${route.profileId ? `/profile/${encodeURIComponent(route.profileId)}` : ''}`
}

/** Clamp a route to what this role may see. Falls back to the role's home page. */
export function resolveRoute(route, role) {
  const ok = allowedViews(role)
  if (!route || !ok.includes(route.view)) return { view: defaultView(role), profileId: null }
  const profileId = route.view === 'hq' && roleOf(role).isManager && !roleOf(role).fleetOnly ? route.profileId || null : null
  return { view: route.view, profileId }
}

// Palette (Cmd+K) list: one place, no drift from the menus.
export const PALETTE_TABS = [
  { view: 'hq', label: 'Team HQ' },
  { view: 'dashboard', label: 'Weekly Overview' },
  { view: 'attendance', label: 'Attendance' },
  { view: 'safety', label: 'Safety (Fleet)' },
  { view: 'leaderboard', label: 'Leaderboard' },
  { view: 'pd', label: 'People Dev Planner' },
  { view: 'dayplan', label: 'Day Planner' },
  { view: 'slc', label: 'SLC Calendar' },
  { view: 'eod', label: 'End of Day' },
  { view: 'shop', label: 'Shop Management' },
  { view: 'loco', label: 'Commercial (LOCO)' },
  { view: 'gauntlet', label: 'Gauntlet' },
]
