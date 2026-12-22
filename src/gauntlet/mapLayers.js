// Map extras (pure data and maths): highways, Utah Lake, canyon roads, route arrows. Coordinates are projected to the 340x440
// Gauntlet map (see mapLogic.js). Hand-placed from public knowledge (+/- 1-2 km): good for orientation, not a survey.
import { MAP_W, MAP_H, projectLatLng } from './mapLogic.js'
export const MAP_LAYERS = {
  utahLake: 'M157.7,311.7L173.9,315L186.4,326.6L198.9,346.3L203.9,369.4L198.9,382.5L188.9,402.3L169,408.9L151.5,395.7L146.5,369.4L146.5,336.4Z',
  i15: 'M134,27L136.5,79.7L156.5,135.6L157.7,181.7L159,208L159,241L159,283.8L171.4,300.2L183.9,306.8L203.9,329.9L218.9,352.9L228.9,375.9L201.4,415.4',
  i80east: 'M161.5,181.7L188.9,191.6L221.4,198.2L246.3,204.8L258.8,214.6',
  us40heber: 'M258.8,214.6L276.3,237.7L280.4,261.7',
  i80tooele: 'M146.5,178.4L109.1,191.6L71.6,214.6L59.6,253.9',
  mvc: 'M134,217.9L134,244.3L134,273.9L146.5,300.2L159,310.1',
}
/** Road layers: id, short label for the map, the path. */
export const ROADS = [
  { id: 'i15', label: 'I-15', d: MAP_LAYERS.i15, label_at: [136, 80] },
  { id: 'i80east', label: 'I-80 (Parleys)', d: MAP_LAYERS.i80east, label_at: [222, 192] },
  { id: 'us40heber', label: 'US-40', d: MAP_LAYERS.us40heber, label_at: [276, 238] },
  { id: 'i80tooele', label: 'I-80 / SR-36', d: MAP_LAYERS.i80tooele, label_at: [78, 206] },
  { id: 'mvc', label: 'Mountain View Corridor', d: MAP_LAYERS.mvc, label_at: [134, 252], minor: true },
]
/** The Great Salt Lake outline as [lng, lat] points, clamped into the view box so nothing is drawn outside the map. */
const LAKE = [[-112.55, 41.25], [-112.45, 41.05], [-112.3, 40.98], [-112.12, 40.8], [-112.05, 40.78], [-112.0, 40.9], [-112.0, 41.1], [-112.1, 41.3], [-112.5, 41.3]]
export const clampPt = ([x, y]) => [Math.min(MAP_W, Math.max(0, x)), Math.min(MAP_H, Math.max(0, y))]
export const lakePath = () => 'M' + LAKE.map(p => clampPt(projectLatLng(p[1], p[0])).join(',')).join('L') + 'Z'
/** Triangle (3 points) pointing from a to b, centred at fraction t of the leg. Null for a leg too short to draw. */
export function arrowAt(a, b, t = 0.6, size = 5) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy)
  if (len < size * 3) return null
  const ux = dx / len, uy = dy / len, cx = a[0] + dx * t, cy = a[1] + dy * t
  const r = n => Math.round(n * 10) / 10
  return [[cx + ux * size, cy + uy * size], [cx - ux * size - uy * size * 0.7, cy - uy * size + ux * size * 0.7], [cx - ux * size + uy * size * 0.7, cy - uy * size - ux * size * 0.7]].map(p => [r(p[0]), r(p[1])])
}
