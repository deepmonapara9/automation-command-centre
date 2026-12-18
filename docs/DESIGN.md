# Design system ("Other")

Light and dark themes share one set of CSS variables in `apps/web/src/app/globals.css`
(`:root` = light, `.dark` = dark), mapped to Tailwind colours in `@theme inline`.
Components use token names only (`bg-surface`, `text-muted`, `border-line`), never raw colours.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| bg | #fafafa | #0b0d10 | page |
| surface | #ffffff | #121418 | cards, sidebar, inputs |
| raised | #f4f4f5 | #1b1e24 | hover, chips |
| line | #e4e4e7 | #2a2e36 | borders |
| fg / muted / subtle | #18181b / #52525b / #6b6b76 | #ececef / #a4adb8 / #8a93a0 | text |
| accent | #5a45c8 | #a995f7 | links, active state |
| primary | #18181b | #ececef | main buttons |
| success / warning / danger | #146c35 / #92600a / #b91c1c | #34d399 / #fbbf24 / #f87171 | status |

All text and badge-on-tint pairs were checked for WCAG AA (at least 4.5:1) in both themes.

Theme choice (system, light, dark) is stored in `localStorage` key `other-theme` and applied before first paint
(`src/lib/theme-script.ts`). Change it from the top bar or the command palette.

Shell: sidebar 244 px (64 px collapsed, remembered), top bar 64 px, content up to 1200 px with 32 px padding,
page title 28 px. Motion: menus 160 ms, overlays 200 ms, drawers 240 ms; all disabled under reduced motion.

Shared components: `components/ui.tsx` (Button, IconButton, Card, PageHeader, StatusBadge, Modal, Async, Skeleton),
`components/menu.tsx` (Menu, PopoverPanel, Tip), `components/shell/topbar-menus.tsx`.

Pages: Overview, Automations (table), Executions (runs table + Activity timeline tab), Schedules,
Approvals, Integrations, Analytics, Settings. Nothing is invented: every number comes from the repositories.
Not built because the product has no such capability: AI Assistant, Team, Billing, "time saved".

## Font
Nunito (variable), self-hosted from the `@fontsource-variable/nunito` package, replacing Inter. Mono stays Geist Mono. Base size 15px, 16px on phones (so form fields never trigger the iOS zoom).

## Phones (under 768px)
- Bottom tab bar: Home, Automations, Approvals (with a pending count), Runs, and More, which opens the full menu. It respects the home-bar safe area.
- Tables become cards (Automations, Executions, Analytics per automation). Every automation card has Run now, Pause or Resume, and Open as full-width buttons. Run now is also on Overview.
- Approvals keep Save draft, Reject and Approve fixed above the tab bar.
- Touch targets are at least 44px tall; controls are 16px text; toasts appear at the top so they never cover the tabs.
- A browser test opens every page at phone width and fails if anything scrolls sideways.
