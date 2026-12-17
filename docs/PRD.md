# Product requirements

The source of truth is the shared doc: **Automation Command Centre: product requirements**
<https://claude.ai/artifact/TpNJN8AZKm3cgsFqGqCNif>

This file records how the repository maps to it, so the two can be compared. When a decision changes, update both.

## Release 1 coverage

Requirements marked "Demo" in release 1 of the PRD:

| ID                                | Where it lives                                                                     |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| OVR-1, OVR-2                      | `features/overview`                                                                |
| OVR-3                             | `features/command/command-palette.tsx` (Ctrl/Cmd + K)                              |
| OVR-4                             | `features/command/planner-dialog.tsx` (matches words to a template; labelled Demo) |
| AUT-1 to AUT-5                    | `features/automations`                                                             |
| RUN-1                             | `features/activity`                                                                |
| RUN-2, RUN-3, RUN-4, RUN-6, RUN-7 | `features/runs/run-inspector.tsx`                                                  |
| APP-1 to APP-5                    | `features/approvals`                                                               |
| INT-1, INT-2                      | `features/integrations`                                                            |
| ANA-1, ANA-2                      | `features/analytics`                                                               |
| SET-1                             | `features/settings`                                                                |

Marked "No" in release 1 and deliberately not built: AUT-6, AUT-7, RUN-5, APP-6, APP-7, INT-4, ANA-3, SET-2, SET-3, SET-4. INT-3 (list affected automations before disconnecting) is included early because it is small.

## Decisions taken while building release 1

- **Demo clock** fixed at 17 Dec 2026, 09:30 Asia/Kolkata. It advances one minute per action so new events order correctly.
- **Persistence** of demo changes is `localStorage`, with a reset in Settings.
- **Run inspector link**: `?run=<id>` on any page opens the drawer. `/runs/<id>` opens it as a full page. On a phone the drawer fills the screen.
- **Expired approvals** are settled lazily when read: the approval becomes EXPIRED, the run is cancelled and an `approval.expired` event is recorded.
- **Retry** keeps every earlier attempt as its own step row. While the X connection is still expired the retry fails again and says why; reconnecting X first lets it succeed.
- **Copies, not references**: the mock repositories return copies of their data, as a real API would, so a screen's "revision I saw" cannot change underneath it.
- **Next.js 16 and React 19** with Tailwind CSS 4. Components in `components/ui.tsx` follow shadcn conventions (Radix primitives, owned and restylable) but were written by hand, so `shadcn` is not a dependency yet.
- **Styling** follows the PRD design system: colours as Tailwind theme tokens in `globals.css`, Inter for the interface, Geist Mono for IDs, times and logs.
