# Architecture (release 1)

```
apps/web
  src/app            routes: thin server files that render a feature
  src/features       one folder per product area (overview, automations, activity,
                     approvals, integrations, analytics, settings, runs, command)
  src/components     app shell, nav, UI primitives, toasts
  src/hooks          useQuery (reads via repositories), useRunHref
  src/lib            formatting and status maps
  src/mocks          demo clock, seed data, store, mock repositories
packages/contracts
  domain.ts          entities and enums, as Zod schemas and types
  events.ts          the product's own event format
  repositories.ts    the interfaces the UI reads through
  rules.ts           X length and cost, draft validation, plan validation
```

## Data flow

1. A screen calls `useQuery((repos) => repos.approvals.list(), [])`.
2. The mock repository reads from the in-memory demo store and returns a copy.
3. A mutation (approve, pause, retry) changes the store, appends an event, and calls `store.commit()`.
4. `commit()` saves to `localStorage` and bumps a version. Every `useQuery` re-reads, so every place that shows the item updates.

To move to release 2, implement `Repositories` against the API and swap the export in `src/mocks/repositories.ts`. Screens do not change.

## Rules enforced in code (`@acc/contracts`)

- A step that acts outside the product must follow an approval step (`validatePlan`).
- A post is limited to 280 characters, counting each link as 23 (`xLength`, `validateDraft`).
- A post with a link costs $0.20 on X, otherwise $0.015 (`xPostCostUsd`), and the approval screen says so.
- One decision per approval: a second one, or one after expiry, is refused (`approvals.approve`, `approvals.reject`).
- Only one run of an automation is active at a time. A second is recorded as cancelled with the reason.
