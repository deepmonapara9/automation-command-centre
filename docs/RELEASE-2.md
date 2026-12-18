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

### How it was verified

- 19 database checks run as two impersonated users inside a transaction that always rolled back: second-user isolation across 7 tables, no forged events, one decision per approval, expiry, stale revisions, server-side draft validation, gapless event sequence, immutable events, pause/resume/archive.
- 7 integration tests drive the real repository code as two real signed-in users against the live project (`repositories.integration.test.ts`). Then the screens were viewed signed in. All test users and rows were deleted afterwards.
- Not tested: two decisions on one approval at the very same instant. It relies on the row lock (`for update`) and was only tested sequentially.

## Next, in order

1. Run engine: schedule, manual run, step handlers, approval wait, publish-once. This unlocks run now, retry and real runs on screen.
2. RSS research, source assessment and drafting through the provider abstraction.
3. X connection (OAuth) and publishing, once an X developer app and test account exist.
4. Switch sign-in on in production (set the two Supabase variables on Vercel, after the Supabase URL settings and an email sender are in place).
5. Release 2 acceptance tests from the PRD.

## Open concern: the Claude Code agent

The PRD says AI proposes and validated code executes, and research steps get no credentials or publishing access. A Claude Code agent can run commands and edit files, which is much wider than that. The plan is to run it only as the research and drafting step, with no credentials, no publish capability and structured, validated output, so it can only propose. It also needs somewhere to run (the worker, likely on AWS) and an API key or Bedrock access, which is not set up yet.

## Needed from you

- X: a developer app and a test account, when you want real publishing.
- The AI runtime: an Anthropic API key or AWS Bedrock access, and where the worker runs.
- Supabase Auth: the site URL and redirect URL for the magic link (the Vercel domain), and an email sender if the built-in one is too limited.
