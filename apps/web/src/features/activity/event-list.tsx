"use client";

import Link from "next/link";
import type { AutomationEvent } from "@acc/contracts";
import { AlertCircle, CheckCircle2, CircleDot, Pause, Play, ShieldCheck } from "lucide-react";
import { useRunHref } from "@/hooks/use-run-href";
import { formatDateTime, relative } from "@/lib/format";

function icon(type: AutomationEvent["type"]) {
  if (type.endsWith(".failed") || type === "approval.rejected")
    return <AlertCircle aria-hidden className="size-4 text-danger" />;
  if (type.endsWith(".completed") || type === "approval.approved")
    return <CheckCircle2 aria-hidden className="size-4 text-success" />;
  if (type.startsWith("approval."))
    return <ShieldCheck aria-hidden className="size-4 text-warning" />;
  if (type === "automation.paused") return <Pause aria-hidden className="size-4 text-warning" />;
  if (type === "automation.resumed" || type === "automation.activated")
    return <Play aria-hidden className="size-4 text-success" />;
  return <CircleDot aria-hidden className="size-4 text-subtle" />;
}

export function EventList({ events, compact }: { events: AutomationEvent[]; compact?: boolean }) {
  const runHref = useRunHref();
  return (
    <ul className="divide-y divide-line">
      {events.map((e) => (
        <li key={e.id} className="flex items-start gap-3 px-4 py-2.5">
          <span className="mt-0.5">{icon(e.type)}</span>
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm">{e.message}</p>
            <p className="text-xs text-subtle">
              <Link
                href={`/automations/${e.automationId}`}
                className="hover:text-fg hover:underline"
              >
                {e.automationName}
              </Link>
              {!compact && <span className="font-mono"> · {e.type}</span>}
              {e.runId && (
                <>
                  {" · "}
                  <Link href={runHref(e.runId)} className="text-accent hover:underline">
                    Open run
                  </Link>
                </>
              )}
            </p>
          </div>
          <time
            dateTime={e.occurredAt}
            title={formatDateTime(e.occurredAt)}
            className="shrink-0 text-xs text-subtle"
          >
            {relative(e.occurredAt)}
          </time>
        </li>
      ))}
    </ul>
  );
}
