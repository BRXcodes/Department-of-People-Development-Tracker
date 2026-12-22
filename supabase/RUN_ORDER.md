# SQL run order (Supabase dashboard > SQL editor > paste one file > Run)
Every file is idempotent: running it again is safe. Tested twice in a fresh Postgres (PGlite) in exactly this order; log: /tmp/next/pg-run.log.
Not in this repo: the `members`, `tasks` and `completions` tables must already exist (your live database has them).

## Already in your database (skip unless you are building a fresh project)
1. `leaderboard_tables.sql`: leaderboard snapshots table.
2. `leaderboard_dedupe.sql`: one snapshot per period and date (needed by leaderboard_protect).
3. `route_days.sql`: per-day job prices table (needed by route_days_protect).
4. `route_stops.sql`, `archives.sql`, `attendance_tables.sql`, `pd_tables.sql`, `hq_tables.sql`, `safety_tables.sql`, `scenario_tables.sql`, `slc_schedule_table.sql`, `engine_table.sql`, `engine_seed_from_attendance.sql`, `day_plans.sql`, `eod_tables.sql`, `eod_ortiz.sql`, `eod_status_updates.sql`, `shop_posts_table.sql`, `loco_table.sql`, `fleet_columns.sql`: older features, run in this order. `archives.sql` is needed by pd_archives_kinds.

## New on `next` (run in this order)
1. `gauntlet_tables.sql`: Gauntlet daily scores. REQUIRED for the Gauntlet. Re-run it even if you ran an old copy: the old one fails with a syntax error and creates nothing, and the new one also fixes flag handling.
2. `gauntlet_manager.sql`: coach view (lessons, assignments, code check, rate limit). Optional; the app hides the coach view without it. Then set the coach code (one INSERT, see the file header). Use a long unique code.
3. `app_feedback.sql`: Feedback table; anon can only send new items and read the last 180 days. Optional; Feedback shows "needs setup" without it. After it runs the inbox cannot change status or delete until step 4 AND the app change in /tmp/next/requests-sql.md are in.
4. `feedback_manager.sql`: manager functions for status, reply and delete (needs steps 2 and 3, and the coach code set). Optional.
5. `push_subscriptions.sql`: reminder devices; adds `push_register` / `push_unregister` and removes direct table access. Optional; needed for reminders. The app falls back to the old behavior with a note if it is not run.
6. `pd_archives_kinds.sql`: lets backups be saved for removed board, Attendance and Safety people. Needs `archives.sql`. Recommended (without it those removals ask to continue without a backup).
7. `pd_soft_delete.sql`: "remove" hides a person instead of deleting; adds `removed_at`. Recommended.
8. `pd_scenario_results.sql`: stores scenario results. Optional.
9. `fleet_repairs.sql`: repair note and cost columns on `tasks`. Optional.
10. `dayops_indexes.sql`: speeds up day screens (needs attendance and safety tables). Optional.
11. `leaderboard_protect.sql`: stops a bad sync or the public key from blanking a leaderboard; keeps a peak per date. Needs `leaderboard_dedupe.sql`. Recommended.
12. `route_days_protect.sql`: same for route days, plus rejects empty days. Needs `route_days.sql`. Recommended.

## After the SQL
- Reminders: follow `supabase/functions/send-reminders/README.md` (cron secret goes in Vault, not in the schedule text).
- If a fake board or day ever inflated a peak: `DELETE FROM leaderboard_peak WHERE ...` or `DELETE FROM route_days_peak WHERE ...` as owner.
