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

## Digest email
- Settings, "Email me digests" (`profiles.email_digests`, off by default). When on, a finished Weekly Research Digest is emailed to the account address.
- The worker records an `email` step on the run: Completed ("Digest emailed to you"), Skipped (no `RESEND_API_KEY`), or Failed with the provider's short reason. An email problem never fails the run.
- Sending uses Resend (`supabase/functions/_shared/email.ts`). Secrets, set in Supabase, Edge Functions, Secrets: `RESEND_API_KEY` (required) and `EMAIL_FROM` (optional; default `Other <onboarding@resend.dev>`). On Resend's free sandbox sender, mail can only go to the Resend account owner's own address.
- Idempotency key `digest-<run id>` stops a repeat from sending twice.

## Draft options
- For the daily X automation, the template drafter now offers up to three different posts from the same sources (one story, a short roundup, a second story). They are saved with the approval and shown under "Other options from the same sources" with a "Use this one" button that puts the text in the editor. They pass the same length, phrase and no-link checks as a draft.
- The worker also reads each chosen article page (description tag, or first long paragraph) and keeps it as `detail`, so a post can use a real sentence even when the feed gives none. The main draft prefers a source that has such a sentence. Page reads use the same address checks as feeds.
- Without an AI model the options only rearrange what the feeds say, so quality depends on the feeds' summaries. Claude API drafting (`ANTHROPIC_API_KEY`) writes real prose and is the proper fix.

## Push notifications
- Settings, Notifications: "Turn on for this device" asks the browser for permission and saves the device (`push_subscriptions`). Two boxes choose what to hear about (an approval is waiting; a run fails), and "Send a test" checks the device works. On iPhone the app must be added to the Home Screen first.
- A database trigger queues a message (`push_outbox`) when an approval is created or a run becomes failed, only if the person has a device and that box is ticked. The worker sends the queue every minute, so a notification arrives within about a minute.
- Messages are encrypted for each device (RFC 8291) and signed with this app's VAPID key (RFC 8292), in `supabase/functions/_shared/webpush.ts`. The key pair is made by the worker on its first run and kept in the vault; the private half never leaves the server. A device the browser has dropped (404 or 410) is forgotten.
- Verified: the encryption decrypts with the independent `http_ece` library in tests; the worker generated its key and ran the send path against a real push service.
- Not verified: delivery to a real phone. Please try Send a test after installing.
