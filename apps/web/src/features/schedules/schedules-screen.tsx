"use client";

import Link from "next/link";
import { CalendarClock } from "lucide-react";
import {
  Async,
  Button,
  Card,
  EmptyState,
  LinkButton,
  PageHeader,
  StatusBadge,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { formatDateTime, relative } from "@/lib/format";
import { AUTOMATION_STATUS } from "@/lib/status";

export function SchedulesScreen() {
  const toast = useToast();
  const q = useQuery((r) => r.automations.list(), []);
  const scheduled = (q.data ?? [])
    .filter((a) => a.schedule && a.status !== "ARCHIVED")
    .sort((a, b) => (a.nextRunAt ?? "9").localeCompare(b.nextRunAt ?? "9"));

  return (
    <>
      <PageHeader
        title="Schedules"
        description="Automations that start on their own, soonest first. Pausing stops future runs."
        actions={
          <LinkButton href="/automations/new" variant="primary">
            New automation
          </LinkButton>
        }
      />
      <Card>
        <Async
          query={q}
          empty={
            q.data && scheduled.length === 0 ? (
              <EmptyState
                title="Nothing is scheduled"
                description="Create an automation with a schedule and it will appear here."
                action={
                  <LinkButton href="/automations/new" size="sm" variant="primary">
                    Create automation
                  </LinkButton>
                }
              />
            ) : undefined
          }
        >
          <ul className="divide-y divide-line">
            {scheduled.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
                <CalendarClock aria-hidden className="size-5 shrink-0 text-subtle" />
                <div className="min-w-0 flex-1 basis-60">
                  <Link
                    href={`/automations/${a.id}`}
                    className="font-medium hover:text-accent hover:underline"
                  >
                    {a.name}
                  </Link>
                  <p className="text-xs text-subtle">
                    {a.schedule!.label} ({a.schedule!.timezone})
                  </p>
                </div>
                <div className="text-sm">
                  {a.status === "ACTIVE" && a.nextRunAt ? (
                    <>
                      <p className="text-muted">Next run {relative(a.nextRunAt)}</p>
                      <p className="text-xs text-subtle">{formatDateTime(a.nextRunAt)}</p>
                    </>
                  ) : (
                    <p className="text-subtle">No upcoming run</p>
                  )}
                </div>
                <StatusBadge {...AUTOMATION_STATUS[a.status]} />
                {a.status === "ACTIVE" && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      const r = await repos.automations.pause(a.id);
                      r.ok ? toast.success(`Paused “${a.name}”.`) : toast.error(r.message);
                    }}
                  >
                    Pause
                  </Button>
                )}
                {a.status === "PAUSED" && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      const r = await repos.automations.resume(a.id);
                      r.ok ? toast.success(`Resumed “${a.name}”.`) : toast.error(r.message);
                    }}
                  >
                    Resume
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Async>
      </Card>
    </>
  );
}
