# send-reminders

Sends Web Push reminders for tasks that have a reminder time (6:00 AM, 12:00 PM, 6:00 PM, Salt Lake time).
People Development scenarios and morning meetings get 6:00 AM automatically.

## One-time setup (cannot be done from the repo)
1. Run `supabase/push_subscriptions.sql` in the SQL editor (creates/updates the table and the `push_register` / `push_unregister` functions the app uses; caps the table at 500 devices).
2. Make a VAPID key pair on your computer: `npx web-push generate-vapid-keys`
   - Public key: put in the app env as `VITE_VAPID_PUBLIC_KEY` and rebuild.
   - Private key: never in the repo or any committed `.env`.
3. Make the cron secret (at least 32 random bytes, e.g. `openssl rand -hex 32`) and set the function secrets:
   `supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com CRON_SECRET=<that value>`
   (`VAPID_SUBJECT` must start with `mailto:` or `https://`; the function refuses to send otherwise.)
4. `supabase functions deploy send-reminders --no-verify-jwt` (the function checks `x-cron-secret` itself).
5. Schedule it (SQL editor; pg_cron, pg_net and Vault must be enabled). Keep the secret in Vault, NOT as text inside `cron.schedule(...)`:
   a literal there is stored in plain text in `cron.job.command` and shows up in `cron.job_run_details` and the net request history,
   readable by anyone with database or dashboard access. Run these two statements separately; replace the placeholders:
   ```sql
   select vault.create_secret('<CRON_SECRET, same value as step 3>', 'cron_secret');
   select cron.schedule('send-reminders', '*/5 * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/send-reminders',
       headers := jsonb_build_object('Content-Type', 'application/json',
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
       body := '{}'::jsonb,
       timeout_milliseconds := 25000);
   $$);
   ```
   To rotate: `supabase secrets set CRON_SECRET=<new>` and `select vault.update_secret((select id from vault.secrets where name = 'cron_secret'), '<new>');`.
   If you already scheduled it with a literal secret: `select cron.unschedule('send-reminders');`, rotate the secret as above, then schedule again.
   The function does nothing outside the three slots, so every 5 minutes is safe. It uses `America/Denver`, so daylight saving needs no change.
   Known limits: a run delayed 5+ minutes past the slot skips that slot, and a double fire inside the 5-minute window sends twice (no sent-marker yet).
## Check it
`curl -X POST .../send-reminders -H 'x-cron-secret: <secret>' -d '{"slot":"06:00","dry_run":true}'` returns how many devices would get a push, without sending.
A wrong or missing secret returns 401.

## Rules built in
- Only these push hosts are contacted: fcm.googleapis.com, android.googleapis.com, *.push.apple.com, *.push.services.mozilla.com, *.notify.windows.com. Any other stored URL is skipped and logged.
- A device answering 404 or 410 is deleted from `push_subscriptions`.
- Each person gets only their own tasks. Tasks already checked off today are skipped.
- Tests for the pure parts: `node --test tests/unit/reminders.test.mjs` (includes the RFC 8291 example message).
