"use client";

import { useEffect, useSyncExternalStore } from "react";
import { liveStatus, startLive } from "@/data/live";
import { cn } from "@/lib/cn";
import { authEnabled } from "@/lib/supabase/config";
import { Tip } from "@/components/menu";

const TEXT = {
  connecting: ["Connecting", "Connecting for live updates."],
  live: ["Live", "Changes appear here as they happen."],
  offline: ["Reconnecting", "Live updates are paused. This page still checks every 15 seconds."],
  off: ["", ""],
} as const;

/** Starts live updates for real accounts and shows whether they are working. */
export function LiveIndicator() {
  const status = useSyncExternalStore(liveStatus.subscribe, liveStatus.get, () => "off" as const);
  useEffect(() => {
    if (!authEnabled) return;
    return startLive();
  }, []);
  if (!authEnabled || status === "off") return null;
  const [label, hint] = TEXT[status];
  return (
    <Tip label={hint}>
      <span
        role="status"
        className="hidden items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-muted sm:inline-flex"
      >
        <span
          aria-hidden
          className={cn(
            "size-1.5 rounded-full",
            status === "live" ? "bg-success" : status === "offline" ? "bg-warning" : "bg-subtle",
          )}
        />
        {label}
      </span>
    </Tip>
  );
}
