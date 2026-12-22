// Salt Lake City data for the Gauntlet engine.
// DRIVE_TIMES and CITY_COORDS are copied from the standalone gauntlet-app (src/franchises/slc.js and coords.js).
// Drive times are the owner's GPS-verified minutes, one direction stored per pair, looked up in both directions.
const GPS_DRIVE_TIMES = {
  'Provo': { 'Lehi': 25, 'Orem': 14, 'American Fork': 23, 'Pleasant Grove': 23, 'Saratoga Springs': 34, 'Eagle Mountain': 54, 'Springville': 16, 'Payson': 21, 'Ogden': 99, 'Layton': 75, 'Bountiful': 61, 'Murray': 42, 'Park City': 65, 'Heber City': 41, 'Tooele': 82, 'West Jordan': 42, 'Herriman': 45, 'Riverton': 37, 'South Jordan': 37, 'Sandy': 34, 'Draper': 34, 'Salt Lake City': 49 },
  'Lehi': { 'Provo': 25, 'Orem': 18, 'American Fork': 10, 'Pleasant Grove': 17, 'Saratoga Springs': 12, 'Eagle Mountain': 31, 'Springville': 30, 'Payson': 34, 'Ogden': 71, 'Layton': 58, 'Bountiful': 48, 'Murray': 29, 'Park City': 60, 'Heber City': 48, 'Tooele': 65, 'West Jordan': 31, 'Herriman': 32, 'Riverton': 24, 'South Jordan': 25, 'Sandy': 22, 'Draper': 21, 'Salt Lake City': 36 },
  'Orem': { 'Provo': 14, 'Lehi': 18, 'American Fork': 16, 'Pleasant Grove': 12, 'Saratoga Springs': 26, 'Eagle Mountain': 42, 'Springville': 22, 'Payson': 27, 'Ogden': 85, 'Layton': 70, 'Bountiful': 60, 'Murray': 39, 'Park City': 59, 'Heber City': 34, 'Tooele': 80, 'West Jordan': 39, 'Herriman': 43, 'Riverton': 34, 'South Jordan': 35, 'Sandy': 31, 'Draper': 32, 'Salt Lake City': 46 },
  'American Fork': { 'Provo': 23, 'Lehi': 10, 'Orem': 16, 'Pleasant Grove': 9, 'Saratoga Springs': 15, 'Eagle Mountain': 33, 'Springville': 26, 'Payson': 30, 'Ogden': 71, 'Layton': 60, 'Bountiful': 48, 'Murray': 29, 'Park City': 60, 'Heber City': 46, 'Tooele': 68, 'West Jordan': 30, 'Herriman': 33, 'Riverton': 24, 'South Jordan': 25, 'Sandy': 21, 'Draper': 22, 'Salt Lake City': 36 },
  'Pleasant Grove': { 'Provo': 23, 'Lehi': 17, 'Orem': 12, 'American Fork': 9, 'Saratoga Springs': 24, 'Eagle Mountain': 41, 'Springville': 28, 'Payson': 33, 'Ogden': 81, 'Layton': 68, 'Bountiful': 57, 'Murray': 36, 'Park City': 70, 'Heber City': 46, 'Tooele': 76, 'West Jordan': 38, 'Herriman': 41, 'Riverton': 31, 'South Jordan': 34, 'Sandy': 30, 'Draper': 29, 'Salt Lake City': 44 },
  'Saratoga Springs': { 'Provo': 34, 'Lehi': 12, 'Orem': 26, 'American Fork': 15, 'Pleasant Grove': 24, 'Eagle Mountain': 22, 'Springville': 37, 'Payson': 42, 'Ogden': 76, 'Layton': 63, 'Bountiful': 52, 'Murray': 32, 'Park City': 63, 'Heber City': 57, 'Tooele': 55, 'West Jordan': 31, 'Herriman': 22, 'Riverton': 17, 'South Jordan': 23, 'Sandy': 25, 'Draper': 25, 'Salt Lake City': 41 },
  'Eagle Mountain': { 'Provo': 54, 'Lehi': 31, 'Orem': 42, 'American Fork': 33, 'Pleasant Grove': 41, 'Saratoga Springs': 22, 'Springville': 64, 'Payson': 69, 'Ogden': 109, 'Layton': 97, 'Bountiful': 85, 'Murray': 57, 'Park City': 93, 'Heber City': 80, 'Tooele': 45, 'West Jordan': 56, 'Herriman': 45, 'Riverton': 40, 'South Jordan': 46, 'Sandy': 50, 'Draper': 49, 'Salt Lake City': 67 },
  'Springville': { 'Provo': 16, 'Lehi': 30, 'Orem': 22, 'American Fork': 26, 'Pleasant Grove': 28, 'Saratoga Springs': 37, 'Eagle Mountain': 64, 'Payson': 20, 'Ogden': 100, 'Layton': 85, 'Bountiful': 73, 'Murray': 50, 'Park City': 73, 'Heber City': 49, 'Tooele': 90, 'West Jordan': 50, 'Herriman': 54, 'Riverton': 44, 'South Jordan': 47, 'Sandy': 41, 'Draper': 42, 'Salt Lake City': 56 },
  'Payson': { 'Provo': 21, 'Lehi': 34, 'Orem': 27, 'American Fork': 30, 'Pleasant Grove': 33, 'Saratoga Springs': 42, 'Eagle Mountain': 69, 'Springville': 20, 'Ogden': 108, 'Layton': 93, 'Bountiful': 81, 'Murray': 57, 'Park City': 81, 'Heber City': 57, 'Tooele': 86, 'West Jordan': 60, 'Herriman': 62, 'Riverton': 52, 'South Jordan': 55, 'Sandy': 50, 'Draper': 50, 'Salt Lake City': 65 },
  'Ogden': { 'Provo': 99, 'Lehi': 71, 'Orem': 85, 'American Fork': 71, 'Pleasant Grove': 81, 'Saratoga Springs': 76, 'Eagle Mountain': 109, 'Springville': 100, 'Payson': 108, 'Layton': 23, 'Bountiful': 35, 'Murray': 50, 'Park City': 75, 'Heber City': 78, 'Tooele': 76, 'West Jordan': 56, 'Herriman': 77, 'Riverton': 74, 'South Jordan': 66, 'Sandy': 65, 'Draper': 73, 'Salt Lake City': 46 },
  'Layton': { 'Provo': 75, 'Lehi': 58, 'Orem': 70, 'American Fork': 60, 'Pleasant Grove': 68, 'Saratoga Springs': 63, 'Eagle Mountain': 97, 'Springville': 85, 'Payson': 93, 'Ogden': 23, 'Bountiful': 21, 'Murray': 37, 'Park City': 60, 'Heber City': 66, 'Tooele': 62, 'West Jordan': 44, 'Herriman': 61, 'Riverton': 57, 'South Jordan': 53, 'Sandy': 49, 'Draper': 56, 'Salt Lake City': 32 },
  'Bountiful': { 'Provo': 61, 'Lehi': 48, 'Orem': 60, 'American Fork': 48, 'Pleasant Grove': 57, 'Saratoga Springs': 52, 'Eagle Mountain': 85, 'Springville': 73, 'Payson': 81, 'Ogden': 35, 'Layton': 21, 'Murray': 27, 'Park City': 50, 'Heber City': 57, 'Tooele': 52, 'West Jordan': 31, 'Herriman': 52, 'Riverton': 46, 'South Jordan': 41, 'Sandy': 40, 'Draper': 45, 'Salt Lake City': 23 },
  'Murray': { 'Provo': 42, 'Lehi': 29, 'Orem': 39, 'American Fork': 29, 'Pleasant Grove': 36, 'Saratoga Springs': 32, 'Eagle Mountain': 57, 'Springville': 50, 'Payson': 57, 'Ogden': 50, 'Layton': 37, 'Bountiful': 27, 'Park City': 42, 'Heber City': 49, 'Tooele': 52, 'West Jordan': 18, 'Herriman': 36, 'Riverton': 29, 'South Jordan': 26, 'Sandy': 19, 'Draper': 28, 'Salt Lake City': 18 },
  'Park City': { 'Provo': 65, 'Lehi': 60, 'Orem': 59, 'American Fork': 60, 'Pleasant Grove': 70, 'Saratoga Springs': 63, 'Eagle Mountain': 93, 'Springville': 73, 'Payson': 81, 'Ogden': 75, 'Layton': 60, 'Bountiful': 50, 'Murray': 42, 'Heber City': 24, 'Tooele': 82, 'West Jordan': 54, 'Herriman': 79, 'Riverton': 68, 'South Jordan': 64, 'Sandy': 55, 'Draper': 59, 'Salt Lake City': 44 },
  'Heber City': { 'Provo': 41, 'Lehi': 48, 'Orem': 34, 'American Fork': 46, 'Pleasant Grove': 46, 'Saratoga Springs': 57, 'Eagle Mountain': 80, 'Springville': 49, 'Payson': 57, 'Ogden': 78, 'Layton': 66, 'Bountiful': 57, 'Murray': 49, 'Park City': 24, 'Tooele': 78, 'West Jordan': 55, 'Herriman': 75, 'Riverton': 66, 'South Jordan': 62, 'Sandy': 60, 'Draper': 61, 'Salt Lake City': 49 },
  'Tooele': { 'Provo': 82, 'Lehi': 65, 'Orem': 80, 'American Fork': 68, 'Pleasant Grove': 76, 'Saratoga Springs': 55, 'Eagle Mountain': 45, 'Springville': 90, 'Payson': 86, 'Ogden': 76, 'Layton': 62, 'Bountiful': 52, 'Murray': 52, 'Park City': 82, 'Heber City': 78, 'West Jordan': 50, 'Herriman': 55, 'Riverton': 61, 'South Jordan': 59, 'Sandy': 58, 'Draper': 63, 'Salt Lake City': 40 },
  'West Jordan': { 'Provo': 42, 'Lehi': 31, 'Orem': 39, 'American Fork': 30, 'Pleasant Grove': 38, 'Saratoga Springs': 31, 'Eagle Mountain': 56, 'Springville': 50, 'Payson': 60, 'Ogden': 56, 'Layton': 44, 'Bountiful': 31, 'Murray': 18, 'Park City': 54, 'Heber City': 55, 'Tooele': 50, 'Herriman': 22, 'Riverton': 15, 'South Jordan': 10, 'Sandy': 12, 'Draper': 20, 'Salt Lake City': 22 },
  'Herriman': { 'Provo': 45, 'Lehi': 32, 'Orem': 43, 'American Fork': 33, 'Pleasant Grove': 41, 'Saratoga Springs': 22, 'Eagle Mountain': 45, 'Springville': 54, 'Payson': 62, 'Ogden': 77, 'Layton': 61, 'Bountiful': 52, 'Murray': 36, 'Park City': 79, 'Heber City': 75, 'Tooele': 55, 'West Jordan': 22, 'Riverton': 16, 'South Jordan': 18, 'Sandy': 23, 'Draper': 24, 'Salt Lake City': 38 },
  'Riverton': { 'Provo': 37, 'Lehi': 24, 'Orem': 34, 'American Fork': 24, 'Pleasant Grove': 31, 'Saratoga Springs': 17, 'Eagle Mountain': 40, 'Springville': 44, 'Payson': 52, 'Ogden': 74, 'Layton': 57, 'Bountiful': 46, 'Murray': 29, 'Park City': 68, 'Heber City': 66, 'Tooele': 61, 'West Jordan': 15, 'Herriman': 16, 'South Jordan': 7, 'Sandy': 14, 'Draper': 11, 'Salt Lake City': 29 },
  'South Jordan': { 'Provo': 37, 'Lehi': 25, 'Orem': 35, 'American Fork': 25, 'Pleasant Grove': 34, 'Saratoga Springs': 23, 'Eagle Mountain': 46, 'Springville': 47, 'Payson': 55, 'Ogden': 66, 'Layton': 53, 'Bountiful': 41, 'Murray': 26, 'Park City': 64, 'Heber City': 62, 'Tooele': 59, 'West Jordan': 10, 'Herriman': 18, 'Riverton': 7, 'Sandy': 11, 'Draper': 18, 'Salt Lake City': 28 },
  'Sandy': { 'Provo': 34, 'Lehi': 22, 'Orem': 31, 'American Fork': 21, 'Pleasant Grove': 30, 'Saratoga Springs': 25, 'Eagle Mountain': 50, 'Springville': 41, 'Payson': 50, 'Ogden': 65, 'Layton': 49, 'Bountiful': 40, 'Murray': 19, 'Park City': 55, 'Heber City': 60, 'Tooele': 58, 'West Jordan': 12, 'Herriman': 23, 'Riverton': 14, 'South Jordan': 11, 'Draper': 14, 'Salt Lake City': 22 },
  'Draper': { 'Provo': 34, 'Lehi': 21, 'Orem': 32, 'American Fork': 22, 'Pleasant Grove': 29, 'Saratoga Springs': 25, 'Eagle Mountain': 49, 'Springville': 42, 'Payson': 50, 'Ogden': 73, 'Layton': 56, 'Bountiful': 45, 'Murray': 28, 'Park City': 59, 'Heber City': 61, 'Tooele': 63, 'West Jordan': 20, 'Herriman': 24, 'Riverton': 11, 'South Jordan': 18, 'Sandy': 14, 'Salt Lake City': 28 },
  'Salt Lake City': { 'Provo': 49, 'Lehi': 36, 'Orem': 46, 'American Fork': 36, 'Pleasant Grove': 44, 'Saratoga Springs': 41, 'Eagle Mountain': 67, 'Springville': 56, 'Payson': 65, 'Ogden': 46, 'Layton': 32, 'Bountiful': 23, 'Murray': 18, 'Park City': 44, 'Heber City': 49, 'Tooele': 40, 'West Jordan': 22, 'Herriman': 38, 'Riverton': 29, 'South Jordan': 28, 'Sandy': 22, 'Draper': 28 },
}
// ---- West Valley City: ALL dump sites (Republic, Transfer station, Ortiz Metal, Nelson Metal) are here.
// It is NOT one of the 23 customer cities and has no job weight. Its drive times are ESTIMATES, not GPS-verified
// (DUMP_ESTIMATED below), calibrated against the GPS table:
// Method: /tmp/g/logic/data/wvc.mjs (anchor interpolation from the 3 nearest GPS cities, 1/d^2 weights, km slope 0.72
// min/km). Leave-one-out test on 9 valley cities: RMSE 3.7 min, p90 6, worst 13. Expect +-4 min for valley cities,
// +-8 for Tooele / Eagle Mountain / Park City / Heber City / Utah County far end.
// Tooele hand-set to 38 (model said 44, but it anchored on the suspect West Jordan-Tooele 50 entry).
const WVC_COORDS = [40.6916, -112.001] // civic centre, 3600 S Constitution Blvd (approx.)
const WVC_DRIVE_TIMES = {
  'West Valley City': {
    'Salt Lake City': 19, 'Murray': 20, 'West Jordan': 18, 'South Jordan': 23, 'Sandy': 21, 'Riverton': 26,
    'Draper': 29, 'Herriman': 31, 'Bountiful': 27, 'Layton': 36, 'Ogden': 49, 'Lehi': 34, 'American Fork': 35,
    'Saratoga Springs': 36, 'Pleasant Grove': 43, 'Orem': 45, 'Provo': 48, 'Springville': 56, 'Payson': 63,
    'Eagle Mountain': 60, 'Tooele': 38, 'Park City': 52, 'Heber City': 57,
  },
}
export const DUMP_CITY = 'West Valley City'
/** True until the owner GPS-checks the West Valley City row. The UI marks dump legs as estimates while true. */
export const DUMP_ESTIMATED = true
/** The owner's GPS table (untouched above) plus the estimated West Valley City row. Looked up in both directions. */
export const DRIVE_TIMES = { ...GPS_DRIVE_TIMES, ...WVC_DRIVE_TIMES }
// City-center [lat, lng] for the SVG map only. Never used for routing.
export const CITY_COORDS = {
  'Salt Lake City': [40.7608, -111.891],
  'Provo': [40.2338, -111.6585],
  'Orem': [40.2969, -111.6946],
  'Lehi': [40.3916, -111.8508],
  'American Fork': [40.3769, -111.7958],
  'Pleasant Grove': [40.3641, -111.7385],
  'Saratoga Springs': [40.3491, -111.9052],
  'Eagle Mountain': [40.3141, -112.0069],
  'Springville': [40.1652, -111.6108],
  'Payson': [40.0444, -111.7321],
  'Ogden': [41.223, -111.9738],
  'Layton': [41.0602, -111.9711],
  'Bountiful': [40.8894, -111.8808],
  'Murray': [40.6669, -111.888],
  'Park City': [40.6461, -111.498],
  'Heber City': [40.507, -111.4133],
  'Tooele': [40.5308, -112.2983],
  'West Jordan': [40.6097, -111.9391],
  'Herriman': [40.5141, -112.033],
  'Riverton': [40.5219, -111.9391],
  'South Jordan': [40.5622, -111.9297],
  'Sandy': [40.5649, -111.838],
  'Draper': [40.5247, -111.8638],
  'West Valley City': WVC_COORDS, // dump location (estimate)
}

/** Every place in the drive matrix: the 23 customer cities plus West Valley City (dumps). */
export const PLACES = Array.from(new Set(Object.keys(DRIVE_TIMES).concat(...Object.values(DRIVE_TIMES).map(Object.keys))))
/** The 23 customer cities (jobs, lessons and coaching only ever use these). */
export const CITIES = PLACES.filter(c => c !== DUMP_CITY)
const CITY_INDEX = Object.fromEntries(PLACES.map((c, i) => [c, i]))
export const CITY_COUNT = PLACES.length

export const FALLBACK_DRIVE = 30

// Row-major drive-time matrix in minutes. Direct legs only: the table breaks the triangle inequality in a few
// places, and the player sees these numbers, so no hidden shortcuts are applied.
export const MATRIX = (() => {
  const m = new Int16Array(CITY_COUNT * CITY_COUNT)
  for (const a of PLACES) for (const b of PLACES) {
    if (a === b) continue
    m[CITY_INDEX[a] * CITY_COUNT + CITY_INDEX[b]] = DRIVE_TIMES[a]?.[b] ?? DRIVE_TIMES[b]?.[a] ?? FALLBACK_DRIVE
  }
  return m
})()

/** City pairs with no entry in either direction (a test requires this to be empty). */
export function missingPairs() {
  const out = []
  for (const a of PLACES) for (const b of PLACES) {
    if (a < b && DRIVE_TIMES[a]?.[b] == null && DRIVE_TIMES[b]?.[a] == null) out.push([a, b])
  }
  return out
}

export function cityIndex(city) {
  const i = CITY_INDEX[city]
  if (i === undefined) throw new Error(`Gauntlet: unknown city "${city}"`)
  return i
}

/** Drive minutes between two city names (0 for the same city). */
export function driveMinutes(a, b) {
  return MATRIX[cityIndex(a) * CITY_COUNT + cityIndex(b)]
}

// ASSUMPTION (owner to confirm): every team starts and ends the day at the shop in Salt Lake City.
export const SHOP_CITY = 'Salt Lake City'

// One dump location for now: every real site (Republic, Transfer station, Ortiz Metal, Nelson Metal) is in West Valley City.
// Dump types by facility (mattress/tire/paint, general, metal, freon) come later.
export const DUMP_SITES = [
  { id: 'dump', name: 'Dump (West Valley City)', city: DUMP_CITY, estimated: DUMP_ESTIMATED },
]

// Cities used by the lessons and by the coaching lines.
export const NORTH_CITIES = ['Bountiful', 'Layton', 'Ogden']
export const SOUTH_CITIES = ['Draper', 'Lehi', 'American Fork', 'Orem', 'Pleasant Grove', 'Provo']

// Where jobs land: share of 1,286 real stops with a city (50 working days, Nov-Dec 2026), with nearby towns folded into the
// closest of the 23 customer cities (Holladay -> Murray, Millcreek -> Salt Lake City, Kaysville -> Layton, ...). City level only.
export const CITY_WEIGHT = {
  'Salt Lake City': 324, Murray: 111, Sandy: 85, Ogden: 83, 'Park City': 72, 'South Jordan': 70, 'West Jordan': 69,
  Layton: 65, Bountiful: 58, Draper: 46, Orem: 35, Riverton: 33, Lehi: 32, 'American Fork': 30, Herriman: 28, Provo: 28,
  Springville: 26, 'Saratoga Springs': 25, 'Eagle Mountain': 20, Tooele: 15, 'Heber City': 14, 'Pleasant Grove': 11, Payson: 6,
}
/** A city this many drive minutes or more from the shop is a "far city" (Provo, Orem, Ogden, Park City, Heber City, Eagle Mountain...). */
export const FAR_MINUTES = 44
// The canyon cities: legs that touch them are slower on a canyon storm day.
export const CANYON_CITIES = ['Park City', 'Heber City']
// Day shape by weekday (0 = Sunday ... 6 = Saturday, America/Denver). teams = trucks on the road (owner's numbers, a bit below the
// route count in the data, which splits some trucks into pairs); perTeam = real jobs per team that weekday (50 days: Sun 5.1,
// Mon 4.8, Tue 4.3, Wed 4.1, Thu 4.1, Fri 4.2, Sat 5.7), kept inside 3.6-5.3 so a Daily stays playable on a phone.
export const WEEKDAY_SHAPE = [
  { teams: 3, perTeam: 5.05 }, { teams: 6, perTeam: 4.84 }, { teams: 5, perTeam: 4.26 }, { teams: 5, perTeam: 4.1 },
  { teams: 5, perTeam: 4.07 }, { teams: 6, perTeam: 4.21 }, { teams: 5, perTeam: 5.3 },
]
/** Share of jobs that are commercial or national accounts (14% of the real stops). */
export const COMMERCIAL_SHARE = 0.14
// Job size mix by customer type, from the clipboard prices of the real stops (price -> the size row with the nearest
// price at or below it). Residential n=1,139, commercial n=194.
export const PRICE_MIX = {
  residential: { '<Min': 0.145, Min: 0.176, '1/8': 0.09, '1/6': 0.065, '1/4': 0.1, '1/3': 0.052, '3/8': 0.025, '1/2': 0.076, '5/8': 0.04, '2/3': 0.028, '3/4': 0.027, '5/6': 0.018, '7/8': 0.005, Full: 0.032, TP: 0.122 },
  commercial: { '<Min': 0.098, Min: 0.139, '1/8': 0.067, '1/6': 0.113, '1/4': 0.057, '1/3': 0.041, '3/8': 0.026, '1/2': 0.062, '5/8': 0.041, '2/3': 0.015, '3/4': 0.015, '5/6': 0.015, '7/8': 0.021, Full: 0.077, TP: 0.211 },
}
// Prices of the real TP jobs ($824 and up), as 10 evenly spaced quantiles per customer type. Under $1,500 a TP job needs one or
// two loads (9.5 to 16 eighths, one mid-job dump trip); $1,500 and up (a third of the real TP jobs) needs three (16.5 to 20,
// two mid-job dump trips).
export const TP_PRICES = {
  residential: [831, 868, 898, 946, 1056, 1176, 1356, 1604, 1796, 2734],
  commercial: [838, 907, 938, 1058, 1266, 1496, 1725, 2074, 2340, 3399],
}
export const TP_MAX_EIGHTHS = 20
/** Size in eighths of a TP-or-bigger job from its price: 9.5 at $824, 16 at $1,499, then up to 20 for $2,500 and more. */
export function tpEighths(price) {
  const e = price < 1500 ? 9.5 + 6.5 * (price - 824) / 676 : 16.5 + 3.5 * Math.min(1, (price - 1500) / 1000)
  return Math.max(9.5, Math.min(TP_MAX_EIGHTHS, Math.round(e * 2) / 2))
}
// Job sizes in eighths of a truck, clipboard price, and share of real jobs (46-day measurement).
// "TP" (truckload plus) is bigger than one truck: 9.5 eighths (its $824 price is about 1.5/8 above Full). The truck fills up,
// drives to the dump mid-job, comes back, and finishes with 1.5/8 left on board. "<Min" has no known price.
export const SIZE_TABLE = [
  { label: '<Min', eighths: 0.25, price: null, share: 0.13 },
  { label: 'Min', eighths: 0.5, price: 158, share: 0.18 },
  { label: '1/8', eighths: 1, price: 258, share: 0.09 },
  { label: '1/6', eighths: 4 / 3, price: 318, share: 0.07 },
  { label: '1/4', eighths: 2, price: 378, share: 0.10 },
  { label: '1/3', eighths: 8 / 3, price: 428, share: 0.05 },
  { label: '3/8', eighths: 3, price: 468, share: 0.03 },
  { label: '1/2', eighths: 4, price: 498, share: 0.08 },
  { label: '5/8', eighths: 5, price: 558, share: 0.04 },
  { label: '2/3', eighths: 16 / 3, price: 608, share: 0.03 },
  { label: '3/4', eighths: 6, price: 648, share: 0.03 },
  { label: '5/6', eighths: 20 / 3, price: 688, share: 0.02 },
  { label: '7/8', eighths: 7, price: 718, share: 0.01 },
  { label: 'Full', eighths: 8, price: 748, share: 0.03 },
  { label: 'TP', eighths: 9.5, price: 824, share: 0.12 },
]
