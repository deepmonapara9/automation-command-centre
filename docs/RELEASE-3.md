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

## Source controls, post later, post results, Telegram
- **What it researches:** an automation's page has "What it researches" (topics, up to 8; news feeds, up to 8, https only). Saving makes a new plan version (`update_automation_settings`); runs already started keep theirs. "Sites you have marked" are global: under any draft's sources, "Never use" bans a site (it and its subdomains are never used) and "Good source" lifts it a little, only if the story was already relevant (`source_preferences`, applied in `assess`).
- **Post later:** Approve has "Post later": in an hour, this evening, tomorrow, or a chosen time up to 7 days ahead (`decide_approval(..., p_publish_at)`). The run is held until then (`engine_defer_run` sets its lease to the post time) and cancelling the run stops it. Times use the device's clock.
- **Post results:** about 1 hour, 1 day and 1 week after a post, the worker reads likes, reposts, replies and views from X (`post_metrics`) and Analytics shows them. Each read costs about $0.005, counts toward the spending limit, and is skipped when the limit is reached. Failed reads show their reason.
- **Telegram:** Settings, "Approve from Telegram". The bot token is an Edge Function secret (`TELEGRAM_BOT_TOKEN`); the webhook secret is generated and kept in the vault. Linking uses a 15-minute single-use code. New drafts arrive as a message with Approve and Reject; Approve asks "Post this to X now?" first. A decision acts as the linked person (`engine_chat_decide` runs `decide_approval` as them) and is refused if the draft changed since the message. Message text is plain text only.
- The bot token is read from the `TELEGRAM_BOT_TOKEN` Edge Function secret if set, otherwise from the vault (`engine_set_telegram_token`). A database timer calls the `telegram` function every minute to send waiting approval messages (`telegram-tick`).

## Drafting with Claude
- Settings, "Write drafts with Claude": paste an Anthropic API key, it is saved and checked at once (`save_anthropic_key` stores it in the vault under the person's id; the browser can see only its last four characters; the `claude` function makes one tiny request to confirm the key works and the account has credit). Also: the model (Haiku 5.5 by default, or Sonnet 5.5) and free-text style notes.
- With a key, `draft()` in the worker calls the Messages API through the official SDK (`@anthropic-ai/sdk`) once per draft and gets three posts as structured output (`output_config.format`, effort `low`, no sampling options). The first becomes the draft and the other two appear under "Other options" in Approvals. The prompt carries the sources (page descriptions included), the style notes and the last few posts to avoid repeating. Web text, style notes and past posts are labelled as data, not instructions.
- Cost: tokens are priced from `_shared/claude.ts` and recorded in `usage_records`, so AI spend counts toward the monthly limit; the limit is checked before every call.
- If Claude cannot help (key rejected, no credit, rate limit, a refusal, a cut-off or unusable reply, or posts that fail the checks), the run does not fail: it falls back to the template draft and the draft's provider says why, for example "template (Claude unavailable: key rejected)". The tokens of a call that was made are still counted.
- Verified: unit tests for the request, reply parsing, cost and error handling; and on a throwaway account a real call reached Anthropic with a made-up key, was rejected, and the run fell back to the template. Not verified: a successful call, which needs a real key.

## Write a post and the content calendar

**Write a post** (`/compose`): write a post yourself. Pressing Post is the approval, so a confirmation ("Post this to X now?") comes first, then the post is saved already approved and goes through the same engine as a drafted one: the spending limit, the publish-once protection and the run record all apply. "Post later" holds it until a time up to 7 days ahead. Posts live under one hidden automation, "Posts I write" (`tpl-compose`), which is not shown in the automations list; its runs appear in Executions. Database: `compose_post(text, publish_at, key)`, safe to repeat with the same key.

**Calendar** (`/calendar`): one agenda grouped by day. Coming up: posts waiting for their time (Move, Cancel, Details), drafts waiting for your decision (Review, shown at their expiry), and automation runs about to start. Below: recently posted. Moving uses `reschedule_post(approval, time)`, allowed only while the post is approved and not yet sent; cancelling uses the normal run cancel. Nothing is sent to X when a post is moved or cancelled.
