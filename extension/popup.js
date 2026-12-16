/* global chrome */
async function render() {
  const { lastSync, lastError, lastErrorAt, lastCount } = await chrome.storage.local.get(['lastSync', 'lastError', 'lastErrorAt', 'lastCount'])
  document.getElementById('status').textContent = lastSync
    ? `Last synced ${new Date(lastSync).toLocaleString()} (${lastCount ?? '?'} people). Syncs at most once an hour when you open ops.1800gotjunk.com.`
    : 'Not synced yet. Open ops.1800gotjunk.com while logged in.'
  document.getElementById('error').textContent = lastError ? `Last problem (${new Date(lastErrorAt).toLocaleString()}): ${lastError}` : ''
}
document.getElementById('force').addEventListener('click', async () => {
  await chrome.storage.local.remove('lastSync')
  document.getElementById('status').textContent = 'OK. Reload any ops.1800gotjunk.com page to sync now.'
})
render()
