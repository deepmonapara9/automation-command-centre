"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { Search } from "lucide-react";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { NAV } from "@/components/nav";
import { cn } from "@/lib/cn";
import { useTheme } from "@/lib/theme";

type Cmd = { id: string; label: string; hint: string; run: () => void | Promise<void> };

function PaletteBody({
  onOpenChange,
  onPlan,
}: {
  onOpenChange: (o: boolean) => void;
  onPlan: (text: string) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [, setTheme] = useTheme();
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const autos = useQuery((r) => r.automations.list(), []);

  const commands = useMemo<Cmd[]>(() => {
    const go = (href: string) => () => router.push(href);
    const list: Cmd[] = [
      ...NAV.map((n) => ({
        id: `nav-${n.href}`,
        label: `Go to ${n.label}`,
        hint: "Navigate",
        run: go(n.href),
      })),
      { id: "create", label: "Create automation", hint: "Create", run: go("/automations/new") },
      {
        id: "theme-light",
        label: "Theme: Light",
        hint: "Preferences",
        run: () => setTheme("light"),
      },
      { id: "theme-dark", label: "Theme: Dark", hint: "Preferences", run: () => setTheme("dark") },
      {
        id: "theme-system",
        label: "Theme: System",
        hint: "Preferences",
        run: () => setTheme("system"),
      },
    ];
    for (const a of autos.data ?? []) {
      list.push({
        id: `open-${a.id}`,
        label: `Open “${a.name}”`,
        hint: "Navigate",
        run: go(`/automations/${a.id}`),
      });
      if (a.status === "ACTIVE")
        list.push({
          id: `pause-${a.id}`,
          label: `Pause “${a.name}”`,
          hint: "Pause",
          run: async () => {
            const r = await repos.automations.pause(a.id);
            r.ok ? toast.success(`Paused “${a.name}”.`) : toast.error(r.message);
          },
        });
      if (a.status === "PAUSED")
        list.push({
          id: `resume-${a.id}`,
          label: `Resume “${a.name}”`,
          hint: "Resume",
          run: async () => {
            const r = await repos.automations.resume(a.id);
            r.ok ? toast.success(`Resumed “${a.name}”.`) : toast.error(r.message);
          },
        });
    }
    return list;
  }, [autos.data, router, toast, setTheme]);

  const results = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return words.length
      ? commands.filter((c) => words.every((w) => c.label.toLowerCase().includes(w)))
      : commands;
  }, [commands, q]);

  const choose = async (c: Cmd | undefined) => {
    if (!c) {
      if (q.trim()) onPlan(q.trim());
      return;
    }
    onOpenChange(false);
    await c.run();
  };

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-3">
        <Search aria-hidden className="size-4 text-subtle" />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-label="Search commands"
          aria-activedescendant={results[index] ? `cmd-${results[index]!.id}` : undefined}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              void choose(results[index]);
            }
          }}
          placeholder="Search, run a command or describe an automation…"
          className="min-h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
        />
      </div>
      <ul id="palette-list" role="listbox" className="max-h-80 overflow-auto p-1.5">
        {results.map((c, i) => (
          <li
            key={c.id}
            id={`cmd-${c.id}`}
            role="option"
            aria-selected={i === index}
            onMouseMove={() => setIndex(i)}
            onClick={() => void choose(c)}
            className={cn(
              "flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-sm",
              i === index ? "bg-raised" : "",
            )}
          >
            <span className="truncate">{c.label}</span>
            <span className="shrink-0 text-xs text-subtle">{c.hint}</span>
          </li>
        ))}
        {results.length === 0 && (
          <li className="px-3 py-3 text-sm text-muted">
            No match. Press Enter to treat this as a description of an automation to create.
          </li>
        )}
      </ul>
    </>
  );
}

export function CommandPalette({
  open,
  onOpenChange,
  onPlan,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onPlan: (text: string) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-overlay overlay-in" />
        <Dialog.Content className="fixed left-1/2 top-[12vh] z-50 w-[min(560px,calc(100vw-1.5rem))] -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Dialog.Description className="sr-only">
            Type to find a screen or action. Use the arrow keys and Enter.
          </Dialog.Description>
          <PaletteBody onOpenChange={onOpenChange} onPlan={onPlan} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
