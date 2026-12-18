"use client";

import { useState } from "react";
import type { Automation } from "@acc/contracts";
import { Play } from "lucide-react";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos } from "@/hooks/use-query";
import { cn } from "@/lib/cn";

/** Starts one run now, from any screen. Says what happened, and why when it cannot. */
export function RunNowButton({
  automation: a,
  size = "sm",
  variant = "secondary",
  className,
}: {
  automation: Pick<Automation, "id" | "name" | "status">;
  size?: "sm" | "md";
  variant?: "primary" | "secondary";
  className?: string;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const can = (a.status === "ACTIVE" || a.status === "PAUSED") && repos.capabilities.runNow;
  if (a.status === "ARCHIVED" || a.status === "DRAFT") return null;
  return (
    <Button
      size={size}
      variant={variant}
      disabled={!can || busy}
      title={can ? undefined : repos.capabilities.unavailableNote}
      aria-label={`Run ${a.name} now`}
      className={cn(className)}
      onClick={async () => {
        setBusy(true);
        const r = await repos.automations.runNow(a.id);
        setBusy(false);
        if (r.ok) toast.success(`${a.name}: ${r.value.summary}`);
        else toast.error(r.message);
      }}
    >
      <Play aria-hidden className="size-3.5" /> {busy ? "Starting…" : "Run now"}
    </Button>
  );
}
