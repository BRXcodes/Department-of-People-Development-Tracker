// Pure map maths for the Gauntlet SVG map (no React). Equirectangular projection with a cosine correction.
import { CITY_COORDS } from './data.js'

export const MAP_W = 340
export const MAP_H = 440
const PAD = 26
const COS = Math.cos(40.7 * Math.PI / 180)
const pts = Object.values(CITY_COORDS)
const LAT0 = Math.min(...pts.map(p => p[0])), LAT1 = Math.max(...pts.map(p => p[0]))
const LNG0 = Math.min(...pts.map(p => p[1])), LNG1 = Math.max(...pts.map(p => p[1]))
const SPAN_X = (LNG1 - LNG0) * COS, SPAN_Y = LAT1 - LAT0
const SCALE = Math.min((MAP_W - 2 * PAD) / SPAN_X, (MAP_H - 2 * PAD) / SPAN_Y)
const OFF_X = (MAP_W - SPAN_X * SCALE) / 2, OFF_Y = (MAP_H - SPAN_Y * SCALE) / 2

/** City name -> [x, y] inside the MAP_W x MAP_H viewBox (north is up). Unknown city -> null. */
export function projectLatLng(lat, lng) {
  const x = OFF_X + (lng - LNG0) * COS * SCALE
  const y = OFF_Y + (LAT1 - lat) * SCALE
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10]
}
export function project(city) {
  const c = CITY_COORDS[city]
  return c ? projectLatLng(c[0], c[1]) : null
}

/** Offset for the n-th of `count` markers sharing one city, so they form a small ring. */
export function ringOffset(n, count, radius = 7) {
  if (count <= 1) return [0, 0]
  const a = (2 * Math.PI * n) / count - Math.PI / 2
  return [Math.round(Math.cos(a) * radius * 10) / 10, Math.round(Math.sin(a) * radius * 10) / 10]
}
