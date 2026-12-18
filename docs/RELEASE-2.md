# Release 2: functional product

Plan and decisions. Source of truth for scope is the PRD: <https://claude.ai/artifact/TpNJN8AZKm3cgsFqGqCNif>

## Decisions (18 Dec 2026)

| Open decision in the PRD | Chosen                                                                                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in method           | Email magic link, through Supabase Auth                                                                                             |
| Where it runs            | Supabase Postgres, web on Vercel. API starts as Next.js route handlers; a separate NestJS API stays possible later. AWS is deferred |
| First research source    | RSS feeds                                                                                                                           |
| X account                | None yet. Publishing stays behind a clearly labelled stub until a test account and X developer app exist                            |
| AI step                  | Claude Code agent runs each task, behind the provider abstraction, with output validated by code. See the open concern below        |

## Done so far

- Supabase project `automation-command-centre` (ref `vmwrtnpmknpxgxetbeyv`, region ap-south-1).
- Schema migration `supabase/migrations/20261218000000_release2_initial_schema.sql`, applied:
  - the PRD's tables, with `profiles` replacing `User` (id is the Supabase Auth user id);
  - row level security on every table, so one user cannot read another's records;
  - `append_event`: gapless per-run sequence, assigned under a lock on the run;
  - `automation_events` cannot be updated or deleted;
  - `decide_approval`: a conditional update on PENDING and unexpired, so two simultaneous decisions give one winner;
  - a unique `publish_key` on drafts, for the publish-once rule.
- Supabase's security advisor reports no issues.

- Email magic-link sign-in with Supabase Auth: `/login`, `/auth/callback`, `/auth/signout`, a `proxy.ts` that refreshes the session and redirects signed-out visitors, and a sign-out button in the header. It switches on only when `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are set, so the public demo is unchanged. Not yet switched on in the deployed site: it would gate the demo while the screens still show mock data.

- Real repositories (`apps/web/src/data/supabase`): the `Repositories` interface implemented on Supabase and used whenever sign-in is on. Migration `supabase/migrations/20261218010000_release2_user_actions.sql` adds the checked database functions (`create_automation`, `set_automation_status`, `cancel_run`, `edit_draft`, `decide_approval`, `expire_approvals`). Users cannot write runs, events or approvals directly. Not live yet, and the UI says so: run now, retry, failure explanations, connecting X (`Repositories.capabilities`).

- Run engine: `supabase/functions/worker` (an Edge Function) plus migrations `..._release2_run_engine.sql` and `..._step_event_wording.sql`. pg_cron wakes it every minute. Scheduled runs are idempotent per scheduled time, only one run of an automation is active at a time (a second is recorded as cancelled with the reason), missed runs are not replayed, schedules keep their local time through daylight saving. Steps: RSS research (public addresses only), source assessment (relevance, recency, reliability), drafting, validation with up to two redrafts, approval, publish. Run now and retry work. The worker proves each call with a secret kept in the vault.
- Not built: publishing to X (the run fails with `X_NOT_CONNECTED`, keeps the approved draft, and is retryable), AI drafting has not been run (needs `ANTHROPIC_API_KEY`), failure explanations, the Claude Code agent runner (needs somewhere to run).

- X connection (built, not yet connected to a real account): the `x-oauth` Edge Function (start, X's callback, disconnect; PKCE; the fewest scopes), tokens in the vault only (`..._x_connection.sql`), and a Connect/Disconnect button on the Integrations page. Publishing is the shared, tested protocol in `supabase/functions/_shared/publish.ts`: claim the draft once, post exactly the approved text, classify X's answer as posted, rejected (safe to retry) or unknown (look at the account's recent posts; if the post is not found, stop and ask a person, never retry). Refreshes tokens that are about to expire.
- **Deployed and verified so far:** the `x-oauth` and `worker` functions are live, and both X secrets are visible to the server (`/functions/v1/x-oauth?health` says `configured: true`). With a signed-in test user, "start" returns the right X sign-in address (your app's client id, only the 4 scopes, PKCE S256, the right return address, no secret in it). A sign-in state works once; a used, unknown or declined callback ends on the Integrations page with a clear message. With X not connected, an approved run fails at publish with "X is not connected", keeps the approved draft, and retries as attempt 2.
- **Verified against the real X (18 Dec 2026):** sign-in at X and the token exchange, a real post, and a retry after a payment refusal. The first publish attempt was refused, then refused again with the reason named ("no credits", HTTP 402), then succeeded on attempt 3 after credits were added. Exactly one post exists (one publish key, one post id), research ran once, the run finished "Published after approval", and $0.015 was recorded against the run. Refresh of an expiring token, reading recent posts to settle an unclear outcome, and the other refusal kinds (rate limit, duplicate, expired access) have still only been tested with a fake X.
- To try it for real: switch sign-in on in production (the two Supabase variables on Vercel, plus the Supabase Site URL and redirect URL, and an email sender), sign in, press Connect on the Integrations page, approve on X, create an automation, press Run now, approve the draft. Posts are real: use a test account.
- A person resolves an "unknown" outcome from the run inspector (migration `..._settle_unclear_publish.sql`).
- The Overview shows a Getting started checklist for real accounts (connect X, create an automation, approve a draft) until all three are done. The template draft now adds one of the source's own sentences, and skips feed boilerplate such as Hacker News's "Article URL: …".

### How it was verified

- 19 database checks run as two impersonated users inside a transaction that always rolled back (isolation across 7 tables, no forged events, one decision per approval, expiry, stale revisions, server-side validation, gapless events, immutable events, pause/resume/archive).
- 7 + 7 integration tests drive the real repositories and the deployed worker as two real signed-in users against the live project: approve, publish refused clearly, retry as attempt 2 without repeating research, run now with the active-run rule, pause cancelling a run, gapless events, and a second user unable to run or retry anything.
- The cron job fired the worker unattended and ran a due automation to "Nothing worth posting today" with the later steps skipped and no draft created.
- 19 unit tests for the engine's pure logic, including address safety (a hex-form IPv6 address that slipped past the first version was caught by a test) and parity with the rules in `@acc/contracts`.
- Two decisions on one approval at the very same instant, against the real database: two approvals, an approval racing a rejection, and five approvals at once each gave exactly one winner and one recorded event; the rest were refused as settled.
- Settling an unclear publish outcome (`resolve_publish`): a plain retry is refused while a post might be live; "posted" (with a validated X link, or none) finishes the run and records the cost once; "not posted" makes it retryable and the retry queues attempt 2; another user cannot settle it. The inspector panel for it is covered by types and lint, not by a browser test.
- Not tested: two workers claiming the same run (relies on `skip locked` and a lease); the Claude drafting path (needs `ANTHROPIC_API_KEY`); redrafting after a failed validation with real AI.
- All test users and rows were deleted afterwards.

## Next, in order

1. Switch on Claude drafting (set `ANTHROPIC_API_KEY`), then run it once and check the first draft.
2. Set `ANTHROPIC_API_KEY` as an Edge Function secret to switch drafting from the template to Claude, then run it once and check the output.
3. Switch sign-in on in production (set the two Supabase variables on Vercel, after the Supabase URL settings and an email sender are in place).
4. Release 2 acceptance tests from the PRD (publish-once under a worker stop, two simultaneous decisions).

## Open concern: the Claude Code agent

The PRD says AI proposes and validated code executes, and research steps get no credentials or publishing access. A Claude Code agent can run commands and edit files, which is much wider than that. The plan is to run it only as the research and drafting step, with no credentials, no publish capability and structured, validated output, so it can only propose. It also needs somewhere to run (the worker, likely on AWS) and an API key or Bedrock access, which is not set up yet.

## Needed from you

- X: a developer app and a test account, when you want real publishing.
- The AI runtime: an Anthropic API key or AWS Bedrock access, and where the worker runs.
- Supabase Auth: the site URL and redirect URL for the magic link (the Vercel domain), and an email sender if the built-in one is too limited.
