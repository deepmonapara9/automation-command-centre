"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  Async,
  Card,
  CardHeader,
  DemoBadge,
  EmptyState,
  LinkButton,
  PageHeader,
  StatusBadge,
} from "@/components/ui";
import { useQuery } from "@/hooks/use-query";
import { isDemo } from "@/lib/supabase/config";
import { pct, relative, formatDateTime } from "@/lib/format";
import { AUTOMATION_STATUS } from "@/lib/status";
import { EventList } from "@/features/activity/event-list";

function Stat({
  label,
  value,
  hint,
  href,
}: {
  label: string;
  value: string;
  hint: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="rounded-xl border border-line bg-surface p-4 transition-colors hover:border-subtle"
    >
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-subtle">{hint}</p>
    </Link>
  );
}

export function Overview() {
  const q = useQuery((r) => r.analytics.dashboard(), []);
  const d = q.data;

  return (
    <>
      <PageHeader
        title="Overview"
        description="What is running, failing and waiting for you."
        actions={
          <LinkButton href="/automations/new" variant="primary">
            New automation
          </LinkButton>
        }
      />
      {isDemo && (
        <p className="mb-4 flex items-center gap-2 text-xs text-muted">
          <DemoBadge /> Demo clock: 17 Dec 2026, 09:30 (Asia/Kolkata). Nothing here is real.
        </p>
      )}

      <Async query={q} rows={8}>
        {d && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label="Active automations"
                value={String(d.activeAutomations)}
                hint="Scheduled or manual"
                href="/automations"
              />
              <Stat
                label="Runs today"
                value={String(d.runsToday)}
                hint="Since midnight"
                href="/activity"
              />
              <Stat
                label="Success rate"
                value={pct(d.successRate)}
                hint="Finished runs"
                href="/analytics"
              />
              <Stat
                label="Pending approvals"
                value={String(d.pendingApprovals)}
                hint={d.pendingApprovals ? "Waiting for you" : "Nothing waiting"}
                href="/approvals"
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
              <Card aria-labelledby="recent-h">
                <CardHeader
                  id="recent-h"
                  title="Recent activity"
                  action={
                    <Link
                      href="/activity"
                      className="flex items-center gap-1 text-xs text-accent hover:underline"
                    >
                      All activity <ArrowRight aria-hidden className="size-3" />
                    </Link>
                  }
                />
                {d.recentEvents.length === 0 ? (
                  <EmptyState
                    title="No activity yet"
                    description="Create an automation or run one to see events here."
                  />
                ) : (
                  <EventList events={d.recentEvents} compact />
                )}
              </Card>

              <div className="space-y-4">
                <Card aria-labelledby="pending-h">
                  <CardHeader
                    id="pending-h"
                    title="Pending approvals"
                    action={
                      <Link href="/approvals" className="text-xs text-accent hover:underline">
                        Open inbox
                      </Link>
                    }
                  />
                  {d.pending.length === 0 ? (
                    <EmptyState
                      title="All caught up"
                      description="Nothing is waiting for approval."
                    />
                  ) : (
                    <ul className="divide-y divide-line">
                      {d.pending.map((a) => (
                        <li key={a.id}>
                          <Link
                            href={`/approvals?id=${a.id}`}
                            className="block px-4 py-3 hover:bg-raised/50"
                          >
                            <p className="text-sm font-medium">{a.automationName}</p>
                            <p className="text-xs text-subtle">
                              {a.action} · expires {relative(a.expiresAt)} (
                              {formatDateTime(a.expiresAt)})
                            </p>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card aria-labelledby="active-h">
                  <CardHeader
                    id="active-h"
                    title="Active automations"
                    action={
                      <Link href="/automations" className="text-xs text-accent hover:underline">
                        All automations
                      </Link>
                    }
                  />
                  {d.activeList.length === 0 ? (
                    <EmptyState
                      title="No active automations"
                      action={
                        <LinkButton href="/automations/new" size="sm">
                          Create one
                        </LinkButton>
                      }
                    />
                  ) : (
                    <ul className="divide-y divide-line">
                      {d.activeList.map((a) => (
                        <li key={a.id}>
                          <Link
                            href={`/automations/${a.id}`}
                            className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-raised/50"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium">{a.name}</span>
                              <span className="block text-xs text-subtle">
                                {a.nextRunAt
                                  ? `Next run ${relative(a.nextRunAt)}`
                                  : "Runs on demand"}
                              </span>
                            </span>
                            <StatusBadge {...AUTOMATION_STATUS[a.status]} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </div>
          </div>
        )}
      </Async>
    </>
  );
}
