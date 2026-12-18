"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Dialog } from "radix-ui";
import { Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import { LiveIndicator } from "@/components/shell/live-indicator";
import { DemoBadge, IconButton } from "@/components/ui";
import { ToastProvider } from "@/components/toast";
import { TooltipProvider, Tip } from "@/components/menu";
import { NAV_SECTIONS, isActive } from "@/components/nav";
import {
  AccountMenu,
  HelpMenu,
  NotificationsMenu,
  ThemeMenu,
} from "@/components/shell/topbar-menus";
import { CommandPalette } from "@/features/command/command-palette";
import { PlannerDialog } from "@/features/command/planner-dialog";
import { RunDrawer } from "@/features/runs/run-drawer";
import { useAttention } from "@/features/attention/use-attention";
import { cn } from "@/lib/cn";
import { usePersistentFlag } from "@/lib/prefs";
import { isDemo } from "@/lib/supabase/config";
import { store } from "@/mocks/store";

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link
      href="/"
      className="flex items-center gap-2.5 rounded-lg px-2 py-1"
      aria-label="Other, home"
    >
      <span
        aria-hidden
        className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary text-[13px] font-semibold text-primary-fg"
      >
        O.
      </span>
      {!collapsed && <span className="text-[15px] font-semibold tracking-tight">Other</span>}
    </Link>
  );
}

function NavList({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const attention = useAttention();
  const pending = attention.approvals.length;
  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {NAV_SECTIONS.map((section) => (
        <div key={section.label} className="flex flex-col gap-0.5">
          {collapsed ? (
            <div aria-hidden className="mx-3 mb-1 h-px bg-line" />
          ) : (
            <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-subtle">
              {section.label}
            </p>
          )}
          {section.items.map((item) => {
            const active = isActive(pathname, item);
            const Icon = item.icon;
            const link = (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                aria-label={collapsed ? item.label : undefined}
                className={cn(
                  "relative flex min-h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors duration-150",
                  collapsed && "justify-center px-0",
                  active
                    ? "bg-raised font-medium text-fg"
                    : "text-muted hover:bg-raised/70 hover:text-fg",
                )}
              >
                {active && (
                  <span
                    aria-hidden
                    className="absolute -left-2 top-2 h-5 w-0.5 rounded-full bg-accent"
                  />
                )}
                <Icon aria-hidden className={cn("size-4 shrink-0", active && "text-accent")} />
                {!collapsed && item.label}
                {item.href === "/approvals" && pending > 0 && (
                  <span
                    aria-label={`${pending} pending`}
                    className={cn(
                      "rounded-full bg-warning/15 px-1.5 font-mono text-xs text-warning",
                      collapsed ? "absolute right-1 top-0.5 px-1 text-[10px]" : "ml-auto",
                    )}
                  >
                    {pending}
                  </span>
                )}
              </Link>
            );
            return collapsed ? (
              <Tip key={item.href} label={item.label} side="right">
                {link}
              </Tip>
            ) : (
              link
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function Inner({ children, userEmail }: { children: ReactNode; userEmail: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const [planner, setPlanner] = useState<string | null>(null);
  const [collapsed, setCollapsed] = usePersistentFlag("other-sidebar-collapsed", false);

  useEffect(() => {
    store.hydrate();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const runId = params.get("run");
  const closeRun = () => {
    const next = new URLSearchParams(params.toString());
    next.delete("run");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <div className="min-h-dvh md:flex">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[70] focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-fg"
      >
        Skip to content
      </a>

      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col gap-5 border-r border-line bg-surface px-3 py-3 transition-[width] duration-200 md:flex",
          collapsed ? "w-16" : "w-[244px]",
        )}
      >
        <div className={cn("flex h-10 items-center", collapsed ? "justify-center" : "px-1")}>
          <Brand collapsed={collapsed} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden pl-2 pr-1">
          <NavList collapsed={collapsed} />
        </div>
        {isDemo && !collapsed && (
          <p className="px-3 text-xs text-subtle">
            <DemoBadge className="mr-1.5" />
            All data in this prototype is simulated.
          </p>
        )}
        <AccountMenu userEmail={userEmail} collapsed={collapsed} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {isDemo && (
          <p className="flex items-center justify-center gap-2 border-b border-line bg-surface px-3 py-1 text-xs text-muted md:hidden">
            <DemoBadge /> Prototype: all data is simulated
          </p>
        )}
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-line bg-bg/85 px-3 backdrop-blur md:px-6">
          <Dialog.Root open={menu} onOpenChange={setMenu}>
            <Dialog.Trigger asChild>
              <IconButton label="Open menu" className="md:hidden">
                <MenuIcon aria-hidden className="size-5" />
              </IconButton>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="overlay-in fixed inset-0 z-40 bg-overlay" />
              <Dialog.Content className="drawer-in fixed inset-y-0 left-0 z-50 flex w-72 flex-col gap-5 border-r border-line bg-surface p-3">
                <Dialog.Title className="sr-only">Menu</Dialog.Title>
                <Dialog.Description className="sr-only">
                  Navigate between sections
                </Dialog.Description>
                <div className="flex items-center justify-between">
                  <Brand />
                  <Dialog.Close asChild>
                    <IconButton label="Close menu">
                      <X aria-hidden className="size-4" />
                    </IconButton>
                  </Dialog.Close>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <NavList onNavigate={() => setMenu(false)} />
                </div>
                <AccountMenu userEmail={userEmail} />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>

          <Tip label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            <IconButton
              label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="max-md:!hidden"
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? (
                <PanelLeftOpen aria-hidden className="size-4" />
              ) : (
                <PanelLeftClose aria-hidden className="size-4" />
              )}
            </IconButton>
          </Tip>

          <button
            type="button"
            onClick={() => setPalette(true)}
            aria-label="Search or run a command"
            className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm text-subtle shadow-card transition-colors duration-150 hover:bg-raised md:max-w-md"
          >
            <Search aria-hidden className="size-4 shrink-0" />
            <span className="truncate">Search or run a command…</span>
            <kbd className="ml-auto hidden shrink-0 rounded border border-line px-1.5 font-mono text-[11px] text-muted sm:inline">
              Ctrl K
            </kbd>
          </button>

          <div className="ml-auto flex items-center gap-1">
            <LiveIndicator />
            <ThemeMenu />
            <HelpMenu />
            <NotificationsMenu />
          </div>
        </header>

        <main id="main" className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8" tabIndex={-1}>
          <div className="mx-auto w-full max-w-[1200px]">{children}</div>
        </main>
      </div>

      <CommandPalette
        open={palette}
        onOpenChange={setPalette}
        onPlan={(t) => {
          setPalette(false);
          setPlanner(t);
        }}
      />
      <PlannerDialog instruction={planner} onClose={() => setPlanner(null)} />
      <RunDrawer runId={runId} onClose={closeRun} />
    </div>
  );
}

export function AppShell({
  children,
  userEmail = null,
}: {
  children: ReactNode;
  userEmail?: string | null;
}) {
  const pathname = usePathname();
  // The sign-in page stands alone, without the sidebar.
  if (pathname === "/login") return <ToastProvider>{children}</ToastProvider>;
  return (
    <ToastProvider>
      <TooltipProvider>
        <Suspense fallback={null}>
          <Inner userEmail={userEmail}>{children}</Inner>
        </Suspense>
      </TooltipProvider>
    </ToastProvider>
  );
}
