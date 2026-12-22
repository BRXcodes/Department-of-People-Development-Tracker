// Pure. One day of ops /api/routes JSON -> anonymous stop rows for the Gauntlet.
// Kept: city (whitelisted), zip, coordinates rounded to ~1 km, times as minutes after midnight (Mountain),
// job type, price, done flag, crew head count. NEVER kept: names, phone, email, address, notes, business, ids, route name.
var TMStops = (function () {
  const CITIES = ['Salt Lake City','West Valley City','West Jordan','South Jordan','Sandy','Murray','Draper','Riverton','Herriman',
    'Taylorsville','Midvale','Holladay','Cottonwood Heights','Millcreek','Kearns','Magna','Bluffdale','North Salt Lake','Woods Cross',
    'West Bountiful','Bountiful','Centerville','Farmington','Kaysville','Layton','Clearfield','Syracuse','Roy','Ogden','South Ogden','Riverdale',
    'Park City','Heber City','Tooele','Stansbury Park','Lehi','American Fork','Pleasant Grove','Lindon','Orem','Vineyard','Provo','Saratoga Springs',
    'Eagle Mountain','Springville','Spanish Fork','Payson','Highland','Alpine','Cedar Hills','Mapleton','Santaquin']
  const CITY_SET = new Map(CITIES.map(c => [c.toLowerCase(), c]))
  const cleanCity = s => (typeof s === 'string' ? CITY_SET.get(s.trim().toLowerCase().replace(/\./g, '')) ?? null : null)
  const cleanZip = s => { const m = /^(84\d{3})(-\d{4})?$/.exec(String(s ?? '').trim()); return m ? m[1] : null }
  const MT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', hour12: false, hour: '2-digit', minute: '2-digit' })
  function minutes(v) {
    if (typeof v !== 'string' || !v) return null
    const s = v.trim()
    if (/T.*(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
      const d = new Date(s); if (isNaN(d)) return null
      const [h, mi] = MT.format(d).split(':').map(Number); return (h % 24) * 60 + mi
    }
    const m = /(?:T|^)(\d{1,2}):(\d{2})/.exec(s)
    return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null
  }
  const toNum = v => { const n = v == null || v === '' || typeof v === 'boolean' ? NaN : Number(v); return isFinite(n) ? n : null }
  // ~1 km grid. Only inside the Wasatch Front box, so a bad value cannot become a precise point elsewhere.
  const lat2 = v => { const n = toNum(v); return n != null && n > 39 && n < 42 ? Math.round(n * 100) / 100 : null }
  const lon2 = v => { const n = toNum(v); return n != null && n > -113 && n < -111 ? Math.round(n * 100) / 100 : null }
  const NOT_DONE = /cancel|cannot|incomplete|no.?show/i, DONE = /complete/i
  function stripStops(json, day) {
    const routes = Array.isArray(json) ? json : []
    const rows = []
    routes.forEach((r, ri) => {
      const apps = Array.isArray(r?.appointments) ? r.appointments : []
      const crew = Array.isArray(r?.crewMembers) ? r.crewMembers.length : null
      const keyed = apps.map((a, i) => ({ a, i, t: minutes(a?.actualStartTime) ?? minutes(a?.scheduledStartTime) ?? 1e6 }))
      keyed.sort((x, y) => x.t - y.t || x.i - y.i)
      keyed.forEach(({ a }, si) => {
        const status = String(a?.status ?? '')
        const type = String(a?.type ?? '').toLowerCase()
        rows.push({
          day, route_no: ri + 1, seq: si + 1, crew,
          city: cleanCity(a?.city), zip: cleanZip(a?.postalCode),
          lat: lat2(a?.latitude), lon: lon2(a?.longitude),
          win_start: minutes(a?.scheduledStartTime), win_end: minutes(a?.scheduledEndTime),
          arrived: minutes(a?.actualStartTime), departed: minutes(a?.actualEndTime),
          price: (() => { const p = toNum(a?.productTotal); return p != null && p >= 0 && p <= 20000 ? Math.round(p) : null })(),
          kind: type === 'commercial' || type === 'residential' || type === 'national' ? type : null,
          done: NOT_DONE.test(status) ? false : DONE.test(status) ? true : null,
        })
      })
    })
    return rows
  }
  return { CITIES, minutes, stripStops }
})()
if (typeof module !== 'undefined') module.exports = TMStops
