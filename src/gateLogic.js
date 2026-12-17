// Keypad gate in front of the whole app. Pure helpers, no React.
// This is a light lock (like a screen door): it keeps casual visitors out, but the check runs
// in the browser, so it is not real security. Real logins are the proper fix for the data.
export const GATE_CODE = '6969'
export const GATE_DAYS = 30
export const GATE_KEY = 'gate_unlocked_until'

// Is this device still unlocked? `stored` is the saved timestamp (ms) as a string.
export function isUnlocked(stored, now = Date.now()) {
  const until = Number(stored)
  return Number.isFinite(until) && until > now
}
export function unlockUntil(now = Date.now(), days = GATE_DAYS) {
  return now + days * 86400000
}
// Digits typed so far -> 'more' (keep typing), 'ok' or 'wrong'.
export function checkEntry(entry, code = GATE_CODE) {
  if (entry.length < code.length) return 'more'
  return entry === code ? 'ok' : 'wrong'
}
