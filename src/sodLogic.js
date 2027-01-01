// Start of Day (SOD): morning truck check-out. Pure: no React, no network.
// row = { id, truck_id, truck_name, day, checked_out_by, motive_photo, took_tools, tools,
//         tool_photo, tool_returned_photo, returned_at, submitted_at }

/** Today's SOD row for a truck, or null. */
export function sodFor(rows, truckId, day) {
  return (rows || []).find(r => r.truck_id === truckId && r.day === day) || null
}

/** What's missing before a SOD check-out can be submitted. form = { truckId, name, motiveDone, tookTools, tools, toolPhotoDone }. */
export function missingForSod(form) {
  const out = []
  if (!form.truckId) out.push('truck')
  if (!String(form.name || '').trim()) out.push('your name')
  if (!form.motiveDone) out.push('Motive screenshot')
  if (form.tookTools) {
    if (!String(form.tools || '').trim()) out.push('which tools')
    if (!form.toolPhotoDone) out.push('tool photo')
  }
  return out
}

/** Build the row to insert on check-out. clipboard/phone are optional labels, e.g. "SLC1". */
export function buildSod({ id, truckId, truckName, day, name, motivePhoto, tookTools, tools, toolPhoto, clipboard, phone }) {
  const clean = v => { const s = String(v || '').trim(); return s || null }
  return {
    id, truck_id: truckId, truck_name: truckName, day,
    checked_out_by: name.trim(), motive_photo: motivePhoto,
    took_tools: !!tookTools,
    tools: tookTools ? String(tools || '').trim() : null,
    tool_photo: tookTools ? toolPhoto : null,
    tool_returned_photo: null, returned_at: null,
    clipboard: clean(clipboard), phone: clean(phone),
    submitted_at: new Date().toISOString(),
  }
}

/** A truck owes a tool return on EOD when it took tools today and hasn't returned them yet. Returns the SOD row or null. */
export function toolReturnDue(rows, truckId, day) {
  const r = sodFor(rows, truckId, day)
  return r && r.took_tools && !r.tool_returned_photo ? r : null
}

/** Check-outs for a day, newest first. */
export function sodForDay(rows, day) {
  return (rows || []).filter(r => r.day === day).sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at))
}

/** Tools still out today (took tools, not yet returned): [{ truck_name, tools, by }]. */
export function toolsOut(rows, day) {
  return sodForDay(rows, day).filter(r => r.took_tools && !r.tool_returned_photo)
    .map(r => ({ truck_name: r.truck_name, tools: r.tools, by: r.checked_out_by }))
}

/** Label for the EOD return-photo slot, e.g. "Return: Straps, Dolly". */
export const returnSlotLabel = tools => `Return: ${tools}`
