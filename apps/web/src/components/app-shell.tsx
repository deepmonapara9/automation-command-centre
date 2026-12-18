"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Dialog } from "radix-ui";
import { Menu, Search, Sparkles, X } from "lucide-react";
import { NAV } from "@/components/nav";
import { isDemo } from "@/lib/supabase/config";
import { Button, DemoBadge } from "@/components/ui";
import { ToastProvider } from "@/components/toast";
import { CommandPalette } from "@/features/command/command-palette";
import { PlannerDialog } from "@/features/command/planner-dialog";
import { RunDrawer } from "@/features/runs/run-drawer";
import { useQuery } from "@/hooks/use-query";
import { cn } from "@/lib/cn";
import { store } from "@/mocks/store";

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const dash = useQuery((r) => r.analytics.dashboard(), []);
  const pending = dash.data?.pendingApprovals ?? 0;
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors",
              active
                ? "bg-raised font-medium text-fg"
                : "text-muted hover:bg-raised/60 hover:text-fg",
            )}
          >
            <Icon aria-hidden className={cn("size-4", active && "text-accent")} />
            {label}
            {href === "/approvals" && pending > 0 && (
              <span
                aria-label={`${pending} pending`}
                className="ml-auto rounded-full bg-warning/15 px-1.5 font-mono text-xs text-warning"
              >
                {pending}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 px-3 py-1">
      <span
        aria-hidden
        className="grid size-7 place-items-center rounded-lg bg-accent text-accent-fg"
      >
        <Sparkles className="size-4" />
      </span>
      <span className="text-sm font-semibold leading-tight">
        Command Centre
        <span className="block text-[11px] font-normal text-subtle">Automation operations</span>
      </span>
    </Link>
  );
}

function Inner({ children, userEmail }: { children: ReactNode; userEmail: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const [planner, setPlanner] = useState<string | null>(null);
  const [text, setText] = useState("");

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
    <div className="min-h-dvh md:grid md:grid-cols-[232px_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[70] focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-fg"
      >
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh flex-col gap-4 border-r border-line bg-surface p-3 md:flex">
        <Brand />
        <NavList />
        {isDemo && (
          <p className="mt-auto px-3 text-xs text-subtle">
            <DemoBadge className="mr-1.5" />
            All data in this prototype is simulated.
          </p>
        )}
      </aside>

      <div className="flex min-w-0 flex-col">
        {isDemo && (
          <p className="flex items-center justify-center gap-2 border-b border-line bg-surface px-3 py-1 text-xs text-muted md:hidden">
            <DemoBadge /> Prototype: all data is simulated
          </p>
        )}
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-bg/90 px-3 py-2.5 backdrop-blur md:px-6">
          <Dialog.Root open={menu} onOpenChange={setMenu}>
            <Dialog.Trigger asChild>
              <Button variant="ghost" className="md:hidden" aria-label="Open menu">
                <Menu aria-hidden className="size-5" />
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
              <Dialog.Content className="drawer-in fixed inset-y-0 left-0 z-50 flex w-72 flex-col gap-4 border-r border-line bg-surface p-3">
                <Dialog.Title className="sr-only">Menu</Dialog.Title>
                <Dialog.Description className="sr-only">
                  Navigate between sections
                </Dialog.Description>
                <div className="flex items-center justify-between">
                  <Brand />
                  <Dialog.Close asChild>
                    <Button variant="ghost" size="sm" aria-label="Close menu">
                      <X aria-hidden className="size-4" />
                    </Button>
                  </Dialog.Close>
                </div>
                <NavList onNavigate={() => setMenu(false)} />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>

          <form
            role="search"
            className="relative min-w-0 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) setPlanner(text.trim());
            }}
          >
            <label htmlFor="command-input" className="sr-only">
              Describe what you want to automate
            </label>
            <Sparkles
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-accent"
            />
            <input
              id="command-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Describe an automation, e.g. “post AI news on X every weekday”"
              className="min-h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm placeholder:text-subtle hover:border-subtle"
            />
          </form>

          <Button
            onClick={() => setPalette(true)}
            aria-label="Open command palette"
            className="gap-2"
          >
            <Search aria-hidden className="size-4" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden rounded border border-line px-1 font-mono text-[11px] text-muted sm:inline">
              Ctrl K
            </kbd>
          </Button>
          {userEmail && (
            <form action="/auth/signout" method="post" className="flex items-center gap-2">
              <span
                className="hidden max-w-40 truncate text-xs text-muted lg:inline"
                title={userEmail}
              >
                {userEmail}
              </span>
              <Button type="submit" size="sm">
                Sign out
              </Button>
            </form>
          )}
        </header>

        <main id="main" className="min-w-0 flex-1 px-3 py-5 md:px-6" tabIndex={-1}>
          <div className="mx-auto w-full max-w-6xl">{children}</div>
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
      <PlannerDialog
        instruction={planner}
        onClose={() => {
          setPlanner(null);
          setText("");
        }}
      />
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
      <Suspense fallback={null}>
        <Inner userEmail={userEmail}>{children}</Inner>
      </Suspense>
    </ToastProvider>
  );
}
