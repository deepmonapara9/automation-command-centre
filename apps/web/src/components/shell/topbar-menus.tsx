"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import {
  AlertCircle,
  Bell,
  CheckSquare,
  ChevronsUpDown,
  CircleHelp,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
} from "lucide-react";
import { IconButton } from "@/components/ui";
import { Menu, MenuItem, MenuLabel, MenuSeparator, PopoverPanel, Tip } from "@/components/menu";
import { useAttention } from "@/features/attention/use-attention";
import { useQuery } from "@/hooks/use-query";
import { useRunHref } from "@/hooks/use-run-href";
import { cn } from "@/lib/cn";
import { relative } from "@/lib/format";
import { isDemo } from "@/lib/supabase/config";
import { useTheme, type ThemeChoice } from "@/lib/theme";
import { useInstall } from "@/lib/install";

const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

export function ThemeMenu() {
  const [theme, setTheme] = useTheme();
  const Current = THEMES.find((t) => t.value === theme)!.icon;
  return (
    <Menu
      width="w-40"
      trigger={
        <IconButton label="Change theme">
          <Current aria-hidden className="size-4" />
        </IconButton>
      }
    >
      <MenuLabel>Theme</MenuLabel>
      {THEMES.map((t) => (
        <MenuItem
          key={t.value}
          active={theme === t.value}
          icon={<t.icon className="size-4" />}
          onSelect={() => setTheme(t.value)}
        >
          {t.label}
        </MenuItem>
      ))}
    </Menu>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Ctrl K", "Open search and commands"],
  ["↑ ↓", "Move through results"],
  ["Enter", "Choose the highlighted result"],
  ["Esc", "Close a menu, panel or drawer"],
  ["Tab", "Move between controls"],
];

export function HelpMenu() {
  const { state, install } = useInstall();
  return (
    <PopoverPanel
      width="w-80"
      trigger={
        <IconButton label="Help">
          <CircleHelp aria-hidden className="size-4" />
        </IconButton>
      }
    >
      <div className="space-y-3 p-4 text-sm">
        <p className="font-medium">Keyboard shortcuts</p>
        <dl className="space-y-1.5">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k} className="flex items-center justify-between gap-3">
              <dt className="text-muted">{d}</dt>
              <dd>
                <kbd className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px]">
                  {k}
                </kbd>
              </dd>
            </div>
          ))}
        </dl>
        <p className="border-t border-line pt-3 text-xs text-muted">
          Nothing is published without your approval. In the command palette you can also describe
          an automation in your own words.
        </p>
        {state === "available" && (
          <button
            type="button"
            onClick={() => void install()}
            className="block text-sm font-medium text-accent underline underline-offset-2"
          >
            Install the app
          </button>
        )}
        <a
          href="https://github.com/deepmonapara9/automation-command-centre#readme"
          target="_blank"
          rel="noreferrer noopener"
          className="inline-block text-xs text-accent underline underline-offset-2"
        >
          Read the documentation
        </a>
      </div>
    </PopoverPanel>
  );
}

/** What needs a person: approvals waiting, and runs that failed in the last 7 days. */
export function NotificationsMenu() {
  const a = useAttention();
  const runHref = useRunHref();
  return (
    <PopoverPanel
      width="w-96"
      trigger={
        <IconButton
          label={a.count ? `Notifications, ${a.count} need attention` : "Notifications"}
          className="relative"
        >
          <Bell aria-hidden className="size-4" />
          {a.count > 0 && (
            <span
              aria-hidden
              className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-danger px-1 font-mono text-[10px] leading-4 text-white"
            >
              {a.count > 9 ? "9+" : a.count}
            </span>
          )}
        </IconButton>
      }
    >
      <div className="border-b border-line px-4 py-3">
        <p className="text-sm font-medium">Needs attention</p>
      </div>
      {a.count === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted">Nothing needs you right now.</p>
      ) : (
        <ul className="max-h-96 divide-y divide-line overflow-auto">
          {a.approvals.map((ap) => (
            <li key={ap.id}>
              <Popover.Close asChild>
                <Link
                  href={`/approvals?id=${ap.id}`}
                  className="flex gap-3 px-4 py-3 hover:bg-raised"
                >
                  <CheckSquare aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                  <span className="min-w-0 text-sm">
                    <span className="block truncate font-medium">Approval waiting</span>
                    <span className="block truncate text-xs text-muted">
                      {ap.automationName} · expires {relative(ap.expiresAt)}
                    </span>
                  </span>
                </Link>
              </Popover.Close>
            </li>
          ))}
          {a.failedRuns.map((r) => (
            <li key={r.id}>
              <Popover.Close asChild>
                <Link href={runHref(r.id)} className="flex gap-3 px-4 py-3 hover:bg-raised">
                  <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
                  <span className="min-w-0 text-sm">
                    <span className="block truncate font-medium">Run failed</span>
                    <span className="block truncate text-xs text-muted">
                      {r.automationName} · {relative(r.createdAt)}
                    </span>
                  </span>
                </Link>
              </Popover.Close>
            </li>
          ))}
        </ul>
      )}
    </PopoverPanel>
  );
}

function signOut() {
  const form = document.createElement("form");
  form.method = "post";
  form.action = "/auth/signout";
  document.body.appendChild(form);
  form.submit();
}

export function AccountMenu({
  userEmail,
  collapsed,
}: {
  userEmail: string | null;
  collapsed?: boolean;
}) {
  const router = useRouter();
  const settings = useQuery((r) => r.settings.get(), []);
  const name = settings.data?.name ?? (isDemo ? "Demo User" : "Your account");
  const email = userEmail ?? settings.data?.email ?? "";
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  const trigger = (
    <button
      type="button"
      aria-label={`Account menu for ${name}`}
      className={cn(
        "flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-line bg-surface p-2 text-left shadow-card transition-colors duration-150 hover:bg-raised",
        collapsed && "justify-center border-transparent bg-transparent p-1 shadow-none",
      )}
    >
      <span
        aria-hidden
        className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-fg"
      >
        {initial}
      </span>
      {!collapsed && (
        <>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-medium">{name}</span>
            <span className="block truncate text-xs text-muted">
              {isDemo ? "Demo workspace" : email}
            </span>
          </span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-subtle" />
        </>
      )}
    </button>
  );
  return (
    <Menu align="start" width="w-60" trigger={trigger}>
      {email && <MenuLabel>{email}</MenuLabel>}
      <MenuItem icon={<Settings className="size-4" />} onSelect={() => router.push("/settings")}>
        Settings
      </MenuItem>
      {!isDemo && (
        <>
          <MenuSeparator />
          <MenuItem danger icon={<LogOut className="size-4" />} onSelect={signOut}>
            Sign out
          </MenuItem>
        </>
      )}
    </Menu>
  );
}

export { Tip };
