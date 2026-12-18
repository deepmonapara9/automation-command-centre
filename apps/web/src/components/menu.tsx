"use client";

import { DropdownMenu, Popover, Tooltip } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Dropdown menu. Keyboard: arrows move, Enter chooses, Escape closes. */
export function Menu({
  trigger,
  children,
  align = "end",
  width = "w-56",
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end";
  width?: string;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={6}
          className={cn(
            "menu-in z-50 rounded-lg border border-line bg-surface p-1 shadow-lg",
            width,
          )}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function MenuItem({
  children,
  onSelect,
  icon,
  active,
  danger,
}: {
  children: ReactNode;
  onSelect: () => void;
  icon?: ReactNode;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className={cn(
        "flex min-h-9 cursor-pointer select-none items-center gap-2 rounded-md px-2.5 text-sm outline-none data-[highlighted]:bg-raised",
        danger ? "text-danger" : "text-fg",
      )}
    >
      {icon && (
        <span aria-hidden className="text-muted">
          {icon}
        </span>
      )}
      <span className="flex-1">{children}</span>
      {active && (
        <span aria-hidden className="text-xs text-accent">
          ●
        </span>
      )}
    </DropdownMenu.Item>
  );
}

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <DropdownMenu.Label className="px-2.5 py-1.5 text-xs font-medium text-subtle">
    {children}
  </DropdownMenu.Label>
);

export const MenuSeparator = () => <DropdownMenu.Separator className="my-1 h-px bg-line" />;

/** A floating panel for richer content than a menu, such as notifications. */
export function PopoverPanel({
  trigger,
  children,
  width = "w-80",
}: {
  trigger: ReactNode;
  children: ReactNode;
  width?: string;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          className={cn(
            "menu-in z-50 max-w-[calc(100vw-1.5rem)] rounded-lg border border-line bg-surface shadow-lg",
            width,
          )}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** A short label shown on hover and keyboard focus. */
export function Tip({
  label,
  children,
  side = "bottom",
}: {
  label: string;
  children: ReactNode;
  side?: "bottom" | "right";
}) {
  return (
    <Tooltip.Root delayDuration={300}>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={side}
          sideOffset={6}
          className="menu-in z-[80] rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-fg"
        >
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export const TooltipProvider = Tooltip.Provider;
