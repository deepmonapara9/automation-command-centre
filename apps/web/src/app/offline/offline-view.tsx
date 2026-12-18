"use client";

import { WifiOff } from "lucide-react";
import { Button } from "@/components/ui";

/** Shown by the app when the phone has no connection. It holds no account data. */
export function OfflineView() {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-3 py-16 text-center">
      <WifiOff aria-hidden className="size-10 text-subtle" />
      <h1 className="text-[28px] font-semibold leading-9 tracking-tight">You are offline</h1>
      <p className="text-muted">
        Other needs a connection to show your automations and runs. Nothing was lost: runs and
        schedules keep going on the server, and anything waiting for approval is still waiting.
      </p>
      <Button variant="primary" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </div>
  );
}
