"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const TABS = [
  { href: "/executions", label: "Runs" },
  { href: "/activity", label: "Activity timeline" },
];

/** Switches between the runs table and the event timeline. */
export function ViewTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Executions views" className="mb-4 flex gap-1 border-b border-line">
      {TABS.map((t) => {
        const on = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              on ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
