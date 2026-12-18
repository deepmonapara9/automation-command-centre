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
import { useAttention } from "@/features/attention/use-attention";
import { RunNowButton } from "@/features/automations/run-now-button";
import { useRunHref } from "@/hooks/use-run-href";
import { cn } from "@/lib/cn";
import { SpendBanner } from "@/features/spending/spending";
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

/** Shown to real accounts until the first approved post. Each step says what to press and where. */
function GettingStarted() {
  const integrations = useQuery((r) => r.integrations.list(), []);
  const automations = useQuery((r) => r.automations.list(), []);
  const approvals = useQuery((r) => r.approvals.list(), []);
  if (integrations.loading || automations.loading || approvals.loading) return null;

  const xConnected =
    integrations.data?.some((i) => i.provider === "x" && i.status === "CONNECTED") ?? false;
  const hasAutomation = (automations.data ?? []).some((a) => a.status !== "ARCHIVED");
  const approved = (approvals.data ?? []).some((a) => a.status === "APPROVED");
  const steps = [
    {
      done: xConnected,
      title: "Connect X",
      hint: "Sign in to X once so approved posts can go out.",
      href: "/integrations",
      cta: "Open Integrations",
    },
    {
      done: hasAutomation,
      title: "Create an automation",
      hint: "Pick the X publisher template and press Create and run once.",
      href: "/automations/new",
      cta: "New automation",
    },
    {
      done: approved,
      title: "Review and approve a draft",
      hint: "A draft appears under Approvals within about a minute. Edit it, then approve.",
      href: "/approvals",
      cta: "Open Approvals",
    },
  ];
  if (steps.every((s) => s.done)) return null;
  const doneCount = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);

  return (
    <Card aria-labelledby="start-h">
      <CardHeader
        id="start-h"
        title="Getting started"
        action={<span className="font-mono text-xs text-muted">{doneCount} of 3 done</span>}
      />
      <ol className="divide-y divide-line">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <span
              aria-hidden
              className={`grid size-6 shrink-0 place-items-center rounded-full border text-xs ${s.done ? "border-success/40 bg-success/10 text-success" : "border-line text-muted"}`}
            >
              {s.done ? "✓" : i + 1}
            </span>
            <div className="min-w-0 flex-1 basis-60">
              <p className="text-sm font-medium">
                {s.title}{" "}
                <span className="font-normal text-muted">· {s.done ? "Done" : "To do"}</span>
              </p>
              {!s.done && <p className="text-xs text-muted">{s.hint}</p>}
            </div>
            {s === next && (
              <LinkButton href={s.href} variant="primary" size="sm">
                {s.cta}
              </LinkButton>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Runs per day for the last 7 days, from the same data as Analytics. */
function RunsChart() {
  const q = useQuery((r) => r.analytics.get(7), []);
  const d = q.data;
  if (!d || d.runs === 0) return null;
  const max = Math.max(1, ...d.daily.map((x) => x.runs));
  const failed = d.daily.reduce((n, x) => n + x.failed, 0);
  return (
    <Card aria-labelledby="chart-h">
      <CardHeader
        id="chart-h"
        title="Runs, last 7 days"
        action={
          <Link href="/analytics" className="text-xs text-accent hover:underline">
            Analytics
          </Link>
        }
      />
      <div className="p-4">
        <div
          role="img"
          aria-label={`Runs per day over 7 days. ${d.runs} runs, ${failed} failed.`}
          className="flex h-24 items-end gap-1.5"
        >
          {d.daily.map((x) => (
            <div
              key={x.date}
              title={`${x.date}: ${x.runs} runs, ${x.failed} failed`}
              className="flex h-full flex-1 flex-col justify-end"
            >
              <div
                className={cn("w-full rounded-sm", x.failed ? "bg-danger" : "bg-accent")}
                style={{ height: `${(x.runs / max) * 100}%`, minHeight: x.runs ? 3 : 0 }}
              />
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          {d.runs} runs · {failed} failed · red bars are days with a failure
        </p>
      </div>
    </Card>
  );
}

function NeedsAttention() {
  const a = useAttention();
  const runHref = useRunHref();
  if (a.loading || a.count === 0) return null;
  return (
    <Card aria-labelledby="attn-h" className="border-warning/40">
      <CardHeader id="attn-h" title={`Needs attention (${a.count})`} />
      <ul className="divide-y divide-line">
        {a.approvals.map((x) => (
          <li key={x.id}>
            <Link href={`/approvals?id=${x.id}`} className="block px-4 py-2.5 hover:bg-raised">
              <p className="text-sm font-medium">Approval waiting: {x.automationName}</p>
              <p className="text-xs text-subtle">Expires {relative(x.expiresAt)}</p>
            </Link>
          </li>
        ))}
        {a.failedRuns.map((r) => (
          <li key={r.id}>
            <Link href={runHref(r.id)} className="block px-4 py-2.5 hover:bg-raised">
              <p className="text-sm font-medium">Run failed: {r.automationName}</p>
              <p className="truncate text-xs text-subtle">{r.summary}</p>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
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

      <SpendBanner />
      {!isDemo && <GettingStarted />}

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
                href="/executions"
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

            <NeedsAttention />
            <RunsChart />
            <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
              <Card aria-labelledby="recent-h">
                <CardHeader
                  id="recent-h"
                  title="Recent activity"
                  action={
                    <Link
                      href="/executions"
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
                        <li key={a.id} className="flex items-center gap-2 pr-3">
                          <Link
                            href={`/automations/${a.id}`}
                            className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3 hover:bg-raised/50"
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
                          <RunNowButton automation={a} />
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
