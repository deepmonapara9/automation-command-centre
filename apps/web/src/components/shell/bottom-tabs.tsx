"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CheckSquare, LayoutGrid, Bot, MoreHorizontal, Play } from "lucide-react";
import { useAttention } from "@/features/attention/use-attention";
import { cn } from "@/lib/cn";

const TABS = [
  { href: "/", label: "Home", icon: LayoutGrid },
  { href: "/automations", label: "Automations", icon: Bot },
  { href: "/approvals", label: "Approvals", icon: CheckSquare },
  { href: "/executions", label: "Runs", icon: Play },
] as const;

/** Phone navigation: the four places used most, always one thumb away. "More" opens the full menu. */
export function BottomTabs({ onMore }: { onMore: () => void }) {
  const pathname = usePathname();
  const { approvals } = useAttention();
  const on = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
  return (
    <nav
      aria-label="Quick navigation"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      {TABS.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={on(href) ? "page" : undefined}
          className={cn(
            "relative flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
            on(href) ? "text-accent" : "text-muted active:bg-raised",
          )}
        >
          <Icon aria-hidden className="size-5" />
          {label}
          {href === "/approvals" && approvals.length > 0 && (
            <span
              aria-label={`${approvals.length} pending`}
              className="absolute right-[22%] top-2 rounded-full bg-warning px-1.5 font-mono text-[10px] leading-4 text-bg"
            >
              {approvals.length}
            </span>
          )}
        </Link>
      ))}
      <button
        type="button"
        onClick={onMore}
        className="flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted active:bg-raised"
      >
        <MoreHorizontal aria-hidden className="size-5" />
        More
      </button>
    </nav>
  );
}
