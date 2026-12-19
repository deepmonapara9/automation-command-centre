import {
  BarChart3,
  Bot,
  CalendarClock,
  CalendarDays,
  PenLine,
  CheckSquare,
  LayoutDashboard,
  Play,
  Plug,
  Settings,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Other paths that belong to this item, so it stays highlighted there. */
  also?: string[];
};

export const NAV_SECTIONS: { label: string; items: NavItem[] }[] = [
  {
    label: "Workspace",
    items: [
      { href: "/", label: "Overview", icon: LayoutDashboard },
      { href: "/automations", label: "Automations", icon: Bot },
      { href: "/executions", label: "Executions", icon: Play, also: ["/activity", "/runs"] },
      { href: "/approvals", label: "Approvals", icon: CheckSquare },
      { href: "/compose", label: "Write a post", icon: PenLine },
      { href: "/calendar", label: "Calendar", icon: CalendarDays },
      { href: "/schedules", label: "Schedules", icon: CalendarClock },
      { href: "/integrations", label: "Integrations", icon: Plug },
    ],
  },
  { label: "Insights", items: [{ href: "/analytics", label: "Analytics", icon: BarChart3 }] },
  { label: "Preferences", items: [{ href: "/settings", label: "Settings", icon: Settings }] },
];

export const NAV: NavItem[] = NAV_SECTIONS.flatMap((s) => s.items);

export function isActive(pathname: string, item: NavItem): boolean {
  const paths = [item.href, ...(item.also ?? [])];
  return paths.some((p) =>
    p === "/" ? pathname === "/" : pathname === p || pathname.startsWith(`${p}/`),
  );
}
