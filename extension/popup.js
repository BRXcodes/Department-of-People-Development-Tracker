/* global chrome */
async function render() {
  const { lastSync, lastError, lastErrorAt, lastCount, routesSync, routesDays, routesError } =
    await chrome.storage.local.get(['lastSync', 'lastError', 'lastErrorAt', 'lastCount', 'routesSync', 'routesDays', 'routesError'])
  document.getElementById('status').textContent = lastSync
    ? `Last synced ${new Date(lastSync).toLocaleString()} (${lastCount ?? '?'} people). Syncs at most once an hour when you open ops.1800gotjunk.com.`
    : 'Not synced yet. Open ops.1800gotjunk.com while logged in.'
  document.getElementById('routes').textContent = routesSync
    ? `Job prices: last pulled ${new Date(routesSync).toLocaleString()} (${routesDays ?? '?'} days).`
    : 'Job prices: not pulled yet.'
  document.getElementById('error').textContent = [
    lastError ? `Last problem (${new Date(lastErrorAt).toLocaleString()}): ${lastError}` : '',
    routesError || '',
  ].filter(Boolean).join(' · ')
}
document.getElementById('force').addEventListener('click', async () => {
  await chrome.storage.local.remove('lastSync')
  document.getElementById('status').textContent = 'OK. Reload any ops.1800gotjunk.com page to sync now.'
})
render()
