// Fuel tracking (pump-screen photo -> gallons + total, for the 15c/gal rebate audit). Pure: no React, no network.
// Row shape (table fuel_logs): { id, truck_id, truck_name, day, total, gallons, price_per_gal, source: 'ocr'|'manual',
//   ocr_total, ocr_gallons, photo_path, logged_by, logged_at, approved, approved_by, approved_at }
export const REBATE_PER_GAL = 0.15
export const MISSING_HOURS = 28 // a truck with no fuel log in this long shows on the "missing" list
// Sane bounds for a single fill-up, used to sanity-check OCR reads and manual entry alike.
export const MIN_TOTAL = 5, MAX_TOTAL = 400
export const MIN_GALLONS = 1, MAX_GALLONS = 60
export const MIN_PRICE = 2, MAX_PRICE = 7

const round2 = n => Math.round(n * 100) / 100

/** total ÷ gallons, rounded to cents. null if either is missing or gallons is 0. */
export function pricePerGal(total, gallons) {
  if (!(total > 0) || !(gallons > 0)) return null
  return round2(total / gallons)
}

/** True when a $ and gallons pair look like a real fill-up (not a misread digit). */
export function plausible(total, gallons) {
  if (!(total >= MIN_TOTAL && total <= MAX_TOTAL)) return false
  if (!(gallons >= MIN_GALLONS && gallons <= MAX_GALLONS)) return false
  const p = pricePerGal(total, gallons)
  return p != null && p >= MIN_PRICE && p <= MAX_PRICE
}

/**
 * Read the two numbers off a pump-screen photo's OCR text. Pure string parsing: no DOM, no image work,
 * so it is easy to test and safe to reuse from the OCR worker or from the review screen.
 * Pump screens print "This Sale" / "$" above a dollar figure and "Gallons" below/near a gallons figure;
 * we look for a number near each label, and fall back to the two largest-looking decimal numbers
 * on the screen (order: bigger number first = $, smaller = gallons, since $ per fill-up is almost
 * always > gallons pumped at today's prices).
 */
export function readPumpText(text) {
  const t = String(text || '')
  const nums = [...t.matchAll(/\d{1,3}(?:[.,]\d{1,3})?/g)].map(m => parseFloat(m[0].replace(',', '.'))).filter(n => Number.isFinite(n))
  const near = (re) => {
    const i = t.search(re)
    if (i < 0) return null
    const after = t.slice(i, i + 40)
    const m = after.match(/\d{1,3}(?:[.,]\d{1,3})?/)
    return m ? parseFloat(m[0].replace(',', '.')) : null
  }
  let total = near(/this\s*sale|sale|\$/i)
  let gallons = near(/gal/i)
  if (total == null || gallons == null) {
    // Fallback: guess from the two most plausible numbers on the screen.
    const sorted = [...nums].sort((a, b) => b - a)
    if (total == null) total = sorted.find(n => n >= MIN_TOTAL && n <= MAX_TOTAL) ?? null
    if (gallons == null) gallons = sorted.slice().reverse().find(n => n >= MIN_GALLONS && n <= MAX_GALLONS && n !== total) ?? null
  }
  return { total, gallons }
}

/** Build the row to save after OCR runs on a fresh upload. Starts unapproved. */
export function buildFuelLog({ id, truckId, truckName, day, ocrTotal, ocrGallons, photoPath, loggedBy }) {
  const ok = plausible(ocrTotal, ocrGallons)
  return {
    id, truck_id: truckId, truck_name: truckName, day,
    total: ok ? ocrTotal : null, gallons: ok ? ocrGallons : null, price_per_gal: ok ? pricePerGal(ocrTotal, ocrGallons) : null,
    source: 'ocr', ocr_total: ocrTotal ?? null, ocr_gallons: ocrGallons ?? null,
    photo_path: photoPath, logged_by: loggedBy, logged_at: new Date().toISOString(),
    approved: false, approved_by: null, approved_at: null,
  }
}

/** Manager corrects or confirms a row. total/gallons are the final numbers to save (may equal the OCR guess). */
export function approveFuelLog(row, total, gallons, approvedBy, now = new Date().toISOString()) {
  return {
    ...row, total, gallons, price_per_gal: pricePerGal(total, gallons),
    source: total === row.ocr_total && gallons === row.ocr_gallons ? row.source : 'manual',
    approved: true, approved_by: approvedBy, approved_at: now,
  }
}

/** Rows waiting for a manager's approve/correct, oldest first (so the longest-waiting shows up top). */
export function needsAttention(rows) {
  return (rows || []).filter(r => !r.approved).sort((a, b) => Date.parse(a.logged_at) - Date.parse(b.logged_at))
}

/** Hours since a truck's newest fuel log (any source, approved or not — the photo itself is what counts). null if it has none on file. */
export function hoursSinceFuel(rows, truckId, now = Date.now()) {
  const mine = (rows || []).filter(r => r.truck_id === truckId)
  if (!mine.length) return null
  const newest = Math.max(...mine.map(r => Date.parse(r.logged_at)))
  return (now - newest) / 3600000
}

/**
 * Trucks over MISSING_HOURS since their last fuel log. `activeTruckIds` should be trucks actually in
 * service (e.g. not retired); a truck with NO fuel log ever is included too, using `sinceIso` (e.g. the
 * truck's add date or a fixed look-back) as its clock start, so a brand-new truck isn't flagged instantly.
 */
export function missingFuel(rows, trucks, now = Date.now()) {
  return (trucks || [])
    .map(t => ({ truck: t, hours: hoursSinceFuel(rows, t.id, now) }))
    .filter(x => x.hours == null || x.hours > MISSING_HOURS)
    .sort((a, b) => (b.hours ?? Infinity) - (a.hours ?? Infinity))
}

/** Approved rows only, for the money totals (an unapproved OCR guess should never count toward the rebate math). */
export function approvedRows(rows) {
  return (rows || []).filter(r => r.approved && r.total != null && r.gallons != null)
}

/** { gallons, total, avgPrice, expectedRebate } across the given approved rows. */
export function sumFuel(rows) {
  const a = approvedRows(rows)
  const gallons = round2(a.reduce((s, r) => s + r.gallons, 0))
  const total = round2(a.reduce((s, r) => s + r.total, 0))
  return { gallons, total, avgPrice: pricePerGal(total, gallons), expectedRebate: round2(gallons * REBATE_PER_GAL) }
}

/** Per-truck rollups for a set of approved rows, sorted by truck name/number the caller already has. */
export function sumByTruck(rows) {
  const a = approvedRows(rows)
  const byTruck = new Map()
  for (const r of a) {
    const cur = byTruck.get(r.truck_id) || { truckId: r.truck_id, truckName: r.truck_name, rows: [] }
    cur.rows.push(r)
    byTruck.set(r.truck_id, cur)
  }
  return [...byTruck.values()].map(x => ({ truckId: x.truckId, truckName: x.truckName, fills: x.rows.length, ...sumFuel(x.rows) }))
}

/** Rows within one calendar month (YYYY-MM), by `day` (YYYY-MM-DD). */
export function forMonth(rows, yyyymm) {
  return (rows || []).filter(r => String(r.day || '').slice(0, 7) === yyyymm)
}

export const monthLabel = yyyymm => new Date(`${yyyymm}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
