"use client";

import { useState } from "react";
import Link from "next/link";
import type { Automation, AutomationStatus } from "@acc/contracts";
import { RunNowButton } from "./run-now-button";
import { Search } from "lucide-react";
import {
  Async,
  Button,
  Card,
  DemoBadge,
  EmptyState,
  Input,
  LinkButton,
  PageHeader,
  Select,
  StatusBadge,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { relative } from "@/lib/format";
import { AUTOMATION_STATUS, RUN_STATUS } from "@/lib/status";

export function AutomationsList() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<AutomationStatus | "">("");
  const q = useQuery(
    (r) => r.automations.list({ query, status: status || undefined }),
    [query, status],
  );
  const runs = useQuery((r) => r.runs.list(), []);

  const lastRun = (id: string) => runs.data?.find((r) => r.automationId === id);

  return (
    <>
      <PageHeader
        title="Automations"
        description="Everything that runs for you, with its trigger and last result."
        actions={
          <LinkButton href="/automations/new" variant="primary">
            New automation
          </LinkButton>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <label htmlFor="auto-search" className="sr-only">
            Search automations
          </label>
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle"
          />
          <Input
            id="auto-search"
            className="pl-9"
            placeholder="Search automations"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="auto-status" className="sr-only">
            Filter by status
          </label>
          <Select
            id="auto-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as AutomationStatus | "")}
            className="w-44"
          >
            <option value="">All statuses</option>
            {(Object.keys(AUTOMATION_STATUS) as AutomationStatus[]).map((s) => (
              <option key={s} value={s}>
                {AUTOMATION_STATUS[s].label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <Card>
        <Async
          query={q}
          empty={
            q.data?.length === 0 ? (
              <EmptyState
                title={query || status ? "No automations match" : "No automations yet"}
                description={
                  query || status ? "Try a different search or filter." : "Start from a template."
                }
                action={
                  query || status ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setQuery("");
                        setStatus("");
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : (
                    <LinkButton href="/automations/new" size="sm" variant="primary">
                      Create automation
                    </LinkButton>
                  )
                }
              />
            ) : undefined
          }
        >
          <ul className="divide-y divide-line md:hidden">
            {q.data?.map((a) => {
              const lr = lastRun(a.id);
              return (
                <li key={a.id} data-testid="automation-item" className="space-y-3 p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/automations/${a.id}`}
                        className="text-base font-semibold hover:text-accent"
                      >
                        {a.name}
                      </Link>
                      <StatusBadge {...AUTOMATION_STATUS[a.status]} />
                    </div>
                    <p className="mt-0.5 text-sm text-muted">{a.description}</p>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                    <dt className="text-subtle">Trigger</dt>
                    <dd>{a.schedule ? a.schedule.label : "On demand"}</dd>
                    <dt className="text-subtle">Next run</dt>
                    <dd>{a.status === "ACTIVE" && a.nextRunAt ? relative(a.nextRunAt) : "—"}</dd>
                    <dt className="text-subtle">Last run</dt>
                    <dd>
                      {lr ? (
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <StatusBadge {...RUN_STATUS[lr.status]} />
                          <span className="text-xs text-subtle">
                            {relative(lr.startedAt ?? lr.createdAt)}
                          </span>
                        </span>
                      ) : (
                        <span className="text-subtle">No runs</span>
                      )}
                    </dd>
                  </dl>
                  {a.demo && <DemoBadge />}
                  <RowActions a={a} wide />
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs font-medium text-muted">
                  <th scope="col" className="px-4 py-2.5">
                    Automation
                  </th>
                  <th scope="col" className="px-4 py-2.5">
                    Trigger
                  </th>
                  <th scope="col" className="px-4 py-2.5">
                    Last run
                  </th>
                  <th scope="col" className="px-4 py-2.5">
                    Next run
                  </th>
                  <th scope="col" className="px-4 py-2.5">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {q.data?.map((a) => {
                  const lr = lastRun(a.id);
                  return (
                    <tr
                      key={a.id}
                      data-testid="automation-item"
                      className="transition-colors hover:bg-raised"
                    >
                      <td className="max-w-72 px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/automations/${a.id}`}
                            className="truncate font-medium hover:text-accent hover:underline"
                          >
                            {a.name}
                          </Link>
                          {a.demo && <DemoBadge />}
                        </div>
                        <p className="truncate text-xs text-subtle">{a.description}</p>
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {a.schedule ? a.schedule.label : "On demand"}
                      </td>
                      <td className="px-4 py-3">
                        {lr ? (
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge {...RUN_STATUS[lr.status]} />
                            <span className="text-xs text-subtle">
                              {relative(lr.startedAt ?? lr.createdAt)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-subtle">No runs</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted">
                        {a.status === "ACTIVE" && a.nextRunAt ? relative(a.nextRunAt) : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge {...AUTOMATION_STATUS[a.status]} />
                      </td>
                      <td className="px-4 py-3">
                        <RowActions a={a} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Async>
      </Card>
    </>
  );
}

/** Run now, Pause or Resume, and Open. On a phone they stretch to fill the row so they are easy to hit. */
function RowActions({
  a,
  wide,
}: {
  a: Pick<Automation, "id" | "name" | "status">;
  wide?: boolean;
}) {
  const toast = useToast();
  const grow = wide ? "flex-1" : "";
  return (
    <div className={wide ? "flex flex-wrap gap-2" : "flex justify-end gap-1.5"}>
      <RunNowButton automation={a} variant={wide ? "primary" : "secondary"} className={grow} />
      {a.status === "ACTIVE" && (
        <Button
          size="sm"
          className={grow}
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
          className={grow}
          onClick={async () => {
            const r = await repos.automations.resume(a.id);
            r.ok ? toast.success(`Resumed “${a.name}”.`) : toast.error(r.message);
          }}
        >
          Resume
        </Button>
      )}
      <LinkButton href={`/automations/${a.id}`} size="sm" className={grow}>
        Open
      </LinkButton>
    </div>
  );
}
