# automation-command-centre

Create, run, monitor and control AI automations from one interface.

> Automate confidently. Observe everything. Intervene whenever necessary.

**Status: release 1, the interactive prototype.** Every screen works on labelled demo data with no backend. Nothing in it is real: no sign-in, no AI, no database, no workers and no real X posts. Everything simulated carries a visible **Demo** label.

The product requirements live in the shared PRD doc: <https://claude.ai/artifact/TpNJN8AZKm3cgsFqGqCNif>. See `docs/PRD.md` for how this repo maps to it.

## Run it

Requires Node 22 and pnpm 10.

```bash
pnpm install
pnpm dev
```

Then open <http://localhost:3000>.

## Sign-in (release 2)

Sign-in is **off by default**, so the public demo is unchanged. To turn it on, copy `apps/web/.env.example` to `apps/web/.env.local` and set the Supabase URL and publishable key. Signed-out visitors are then sent to `/login` and get an email magic link.

In the Supabase dashboard (Authentication, URL Configuration) set the Site URL to your deployed address and add `<your address>/auth/callback` to the redirect URLs, or the emailed link will not return to the app. Supabase's built-in email sender is heavily rate limited, so use your own SMTP provider before real users sign in.

With sign-in on, every screen reads and writes the real database as the signed-in user (`apps/web/src/data/supabase`). Row level security means nobody can read another person's records, and every change goes through checked database functions that save the state and its event together. A new account starts empty.

Not live yet, and the screens say so instead of showing a button that cannot work: running an automation, retrying a failed run, failure explanations and connecting X. They arrive with the run engine and the X connection. Approving a draft records the decision; publishing starts when the engine exists.

## Checks

```bash
pnpm lint        # ESLint
pnpm typecheck   # TypeScript
pnpm test        # unit tests (Vitest)
pnpm build       # production build
pnpm check       # all four, via Turborepo
pnpm e2e         # browser tests (Playwright), after a build
```

`pnpm test` also contains an integration test of the real repositories. It is skipped unless `ACC_TEST_A_PW`, `ACC_TEST_B_PW` and the two Supabase variables are set, and needs two throwaway users plus seeded rows, so it is not part of the normal run. `pnpm e2e:auth` builds with sign-in on (dummy Supabase settings, email endpoint mocked) and tests the sign-in flow.

`pnpm e2e` drives the production build on desktop and phone viewports and walks through the release 1 definition of done. Install the browser once with `pnpm --filter @acc/web exec playwright install chromium`.

## Layout

```
apps/web             Next.js dashboard (the only app in release 1)
packages/contracts   Shared types, Zod schemas, event format, repository interfaces, plan rules
packages/config      Shared TypeScript and Prettier settings
docs                 PRD pointer and architecture notes
```

Folders for `api`, `worker` and `database` are created when they are first needed (release 2).

## Demo data

- Fixed seed data and a fixed demo clock: **17 Dec 2026, 09:30 (Asia/Kolkata)**. Screenshots and tests stay stable.
- Changes you make (pause, approve, edit, create) are kept in your browser's `localStorage` only. **Settings → Reset demo data** restores the seed.
- Seed covers active, paused, draft and archived automations; queued, running, waiting, completed, failed and cancelled runs; one failure with a clear cause (expired X access); two pending approvals plus approved and rejected examples. No real credentials, account IDs or post links.

## Architecture rules that hold in release 1

- The interface reads data only through the repository interfaces in `@acc/contracts`. The mock versions in `apps/web/src/mocks` come first; API versions replace them without UI changes.
- Business logic stays out of React components. Validation rules (X length, link cost, plan checks) live in `@acc/contracts`.
- The event format belongs to the product, not to any execution engine.
- Nothing is faked: simulated data, connections and runs are labelled.
