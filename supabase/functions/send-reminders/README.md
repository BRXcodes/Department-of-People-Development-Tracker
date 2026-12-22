# send-reminders

Sends Web Push reminders for tasks that have a reminder time (6:00 AM, 12:00 PM, 6:00 PM, Salt Lake time).
People Development scenarios and morning meetings get 6:00 AM automatically.

## One-time setup (cannot be done from the repo)
1. Run `supabase/push_subscriptions.sql` in the SQL editor (creates/updates the table and its policies).
2. Make a VAPID key pair on your computer: `npx web-push generate-vapid-keys`
   - Public key: put in the app env as `VITE_VAPID_PUBLIC_KEY` and rebuild.
   - Private key: never in the repo or any committed `.env`.
3. `supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com CRON_SECRET=<long random string>`
4. `supabase functions deploy send-reminders --no-verify-jwt` (the function checks `x-cron-secret` itself).
5. Schedule it (SQL editor; pg_cron and pg_net extensions must be enabled). Replace the two placeholders:
   ```sql
   select cron.schedule('send-reminders', '*/5 * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/send-reminders',
       headers := '{"Content-Type":"application/json","x-cron-secret":"<CRON_SECRET>"}'::jsonb,
       body := '{}'::jsonb);
   $$);
   ```
   The function does nothing outside the three slots, so every 5 minutes is safe. It uses `America/Denver`, so daylight saving needs no change.

## Check it
`curl -X POST .../send-reminders -H 'x-cron-secret: <secret>' -d '{"slot":"06:00","dry_run":true}'` returns how many devices would get a push, without sending.
A wrong or missing secret returns 401.

## Rules built in
- Only these push hosts are contacted: fcm.googleapis.com, android.googleapis.com, *.push.apple.com, *.push.services.mozilla.com, *.notify.windows.com. Any other stored URL is skipped and logged.
- A device answering 404 or 410 is deleted from `push_subscriptions`.
- Each person gets only their own tasks. Tasks already checked off today are skipped.
- Tests for the pure parts: `node --test tests/unit/reminders.test.mjs` (includes the RFC 8291 example message).
