# Release 3 (so far): spending limit, live updates, export

## Monthly spending limit
- Set in Settings. Empty means no limit; 0 stops everything that costs money. Stored in `profiles.monthly_limit_usd`.
- Spend is the sum of `usage_records.cost_usd` for the calendar month in the person's time zone (`my_spend()`).
- Enforced on the server, not only on screen:
  - A scheduled or manual run that would start at or over the limit is recorded as cancelled, with the reason (`engine_enqueue_scheduled`, `run_now`).
  - The AI drafting step stops with `SPEND_LIMIT` before calling the AI provider (`engine_over_limit`).
  - Publishing to X checks `spent + cost of this post` before the claim; if over, the run fails with `SPEND_LIMIT` and the approved draft is kept, so Retry works after the limit is raised.
- Overview and Analytics show a banner from 80% (warning) and at 100% (reached).
- Known gap: AI token cost is recorded with no price (`cost_usd` null), so only X costs and priced usage count today.

## Live updates
- Real accounts subscribe to Supabase Realtime for runs, steps, approvals, drafts and events (migration `20261219010000_realtime.sql`). Row-level security decides which rows arrive. Bursts merge into one refresh.
- The top bar shows Live, Connecting or Reconnecting. When live, the page still re-checks every minute; otherwise every 15 seconds.

## Export
- Executions (CSV, JSON), Activity (CSV, JSON), Analytics (per automation CSV, runs per day CSV, JSON). Built in the browser from what the screen shows, filters included.
- CSV cells that start with `=`, `+`, `-` or `@` get a leading apostrophe so web text cannot run as a spreadsheet formula.
