# Tests

- `npm test` runs `tests/unit/`: the pure logic (leaderboard, prices and discounts, PD planning, fleet,
  End of Day, Day Planner pieces, week discard). No network. Names in these files are made up.
- `npm run test:live` runs `tests/live/` against the real Supabase data (read-only). That folder is
  gitignored because it refers to real employees; it only exists on the owner's machine.

Run `npm test` before every push.
