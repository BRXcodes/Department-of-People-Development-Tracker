# Team Manager Sync (Chrome extension)

Copies leaderboard stats from ops.1800gotjunk.com into the Team Manager app whenever
a manager with this extension opens any ops page while logged in. At most once an hour.

- Uses the login already in your browser. Stores no passwords.
- Copies the leaderboard stats including revenue (total and residential). Commercial = total minus residential.
- Saves two snapshots each time: this month to date, and last month.
- Job prices (1.3+): pulls each day's routes for the price of every job (clipboard price, and from 1.4 the
  subtotal and discount amounts), its type, status
  and crew names. Customer names, phones, addresses and notes are dropped in your browser and never uploaded.
  First sync pulls the 1st of last month to today; after that, the last 7 days.

- Stops (1.5+): per stop only city, zip, location rounded to about 1 km, appointment window, actual start and end, job type, price and done flag go to `route_stops` (for The Gauntlet). Names, phones, emails, street addresses and notes are never read into the upload.
## Setup (once)
1. Run `supabase/leaderboard_tables.sql` and `supabase/route_days.sql` (and, for 1.5, `supabase/route_stops.sql`) in the Supabase SQL editor.
2. In this repo: `npm run build:extension` (writes `extension/config.js` from `.env`; it's gitignored).
3. Chrome: open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, pick this `extension/` folder.
4. Open ops.1800gotjunk.com. A purple "Team Manager: synced N people" note appears bottom-right.

Click the extension icon to see the last sync time or any error.
To install on another manager's computer, copy this folder including `config.js` and repeat step 3.
