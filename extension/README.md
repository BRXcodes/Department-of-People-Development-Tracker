# Team Manager Sync (Chrome extension)

Copies leaderboard stats from ops.1800gotjunk.com into the Team Manager app whenever
a manager with this extension opens any ops page while logged in. At most once an hour.

- Uses the login already in your browser. Stores no passwords.
- Copies the leaderboard stats including revenue (total and residential). Commercial = total minus residential.
- Saves two snapshots each time: this month to date, and last month.

## Setup (once)
1. Run `supabase/leaderboard_tables.sql` in the Supabase SQL editor.
2. In this repo: `npm run build:extension` (writes `extension/config.js` from `.env`; it's gitignored).
3. Chrome: open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, pick this `extension/` folder.
4. Open ops.1800gotjunk.com. A purple "Team Manager: synced N people" note appears bottom-right.

Click the extension icon to see the last sync time or any error.
To install on another manager's computer, copy this folder including `config.js` and repeat step 3.
