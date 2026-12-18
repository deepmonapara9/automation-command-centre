"use client";

import { useState } from "react";
import Link from "next/link";
import type { RunStatus } from "@acc/contracts";
import { Search } from "lucide-react";
import {
  Async,
  Button,
  Card,
  DemoBadge,
  EmptyState,
  Input,
  PageHeader,
  Select,
  StatusBadge,
} from "@/components/ui";
import { useQuery } from "@/hooks/use-query";
import { useRunHref } from "@/hooks/use-run-href";
import { duration, formatDateTime, relative, usd } from "@/lib/format";
import { RUN_STATUS } from "@/lib/status";
import { ExportMenu } from "@/components/export-menu";
import { toCsv, toJson } from "@/lib/export";
import { ViewTabs } from "./view-tabs";

export function ExecutionsScreen() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<RunStatus | "">("");
  const [automationId, setAutomationId] = useState("");
  const runHref = useRunHref();

  const autos = useQuery((r) => r.automations.list(), []);
  const q = useQuery(
    (r) => r.runs.list({ status: status || undefined, automationId: automationId || undefined }),
    [status, automationId],
  );

  const needle = query.trim().toLowerCase();
  const rows = (q.data ?? []).filter(
    (r) =>
      !needle ||
      r.automationName.toLowerCase().includes(needle) ||
      r.summary.toLowerCase().includes(needle) ||
      r.id.toLowerCase().includes(needle),
  );
  const filtered = !!(needle || status || automationId);

  return (
    <>
      <PageHeader
        title="Executions"
        description="Every run, newest first. Open one to see its steps, result and any problem."
        actions={
          <ExportMenu
            count={rows.length}
            files={[
              {
                label: "Download CSV",
                filename: "executions-{date}.csv",
                mime: "text/csv",
                build: () =>
                  toCsv(
                    [
                      "Run id",
                      "Automation",
                      "Status",
                      "Trigger",
                      "Started",
                      "Completed",
                      "Duration (ms)",
                      "Tokens",
                      "Cost (USD)",
                      "Result",
                    ],
                    rows.map((r) => [
                      r.id,
                      r.automationName,
                      r.status,
                      r.triggeredBy,
                      r.startedAt,
                      r.completedAt,
                      r.durationMs,
                      r.tokens,
                      r.costUsd,
                      r.summary,
                    ]),
                  ),
              },
              {
                label: "Download JSON",
                filename: "executions-{date}.json",
                mime: "application/json",
                build: () => toJson(rows),
              },
            ]}
          />
        }
      />
      <ViewTabs />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <label htmlFor="ex-search" className="sr-only">
            Search executions
          </label>
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle"
          />
          <Input
            id="ex-search"
            className="pl-9"
            placeholder="Search by automation, result or run id"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="ex-status" className="sr-only">
            Filter by status
          </label>
          <Select
            id="ex-status"
            className="w-48"
            value={status}
            onChange={(e) => setStatus(e.target.value as RunStatus | "")}
          >
            <option value="">All statuses</option>
            {(Object.keys(RUN_STATUS) as RunStatus[]).map((s) => (
              <option key={s} value={s}>
                {RUN_STATUS[s].label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="ex-auto" className="sr-only">
            Filter by automation
          </label>
          <Select
            id="ex-auto"
            className="w-52"
            value={automationId}
            onChange={(e) => setAutomationId(e.target.value)}
          >
            <option value="">All automations</option>
            {autos.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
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
                title={filtered ? "No executions match" : "No executions yet"}
                description={
                  filtered
                    ? "Try a different search or filter."
                    : "Runs appear here as soon as an automation runs."
                }
                action={
                  filtered ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setQuery("");
                        setStatus("");
                        setAutomationId("");
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            ) : undefined
          }
        >
          {rows.length === 0 ? (
            <EmptyState
              title="No executions match"
              description="Try a different search or filter."
            />
          ) : (
            <>
              <ul className="divide-y divide-line md:hidden">
                {rows.map((r) => (
                  <li key={r.id} data-testid="execution-item">
                    <Link href={runHref(r.id)} className="block space-y-1.5 p-4 active:bg-raised">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-base font-semibold">{r.automationName}</span>
                        <StatusBadge {...RUN_STATUS[r.status]} />
                      </div>
                      <p className="text-sm text-muted">{r.summary}</p>
                      <p className="flex flex-wrap gap-x-3 text-xs text-subtle">
                        <span>{r.triggeredBy === "SCHEDULE" ? "Schedule" : "Manual"}</span>
                        <span>{relative(r.startedAt ?? r.createdAt)}</span>
                        <span>{duration(r.durationMs)}</span>
                        <span className="font-mono">{usd(r.costUsd)}</span>
                        {r.demo && <DemoBadge />}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs font-medium text-muted">
                      <th scope="col" className="px-4 py-2.5">
                        Automation
                      </th>
                      <th scope="col" className="px-4 py-2.5">
                        Status
                      </th>
                      <th scope="col" className="px-4 py-2.5">
                        Trigger
                      </th>
                      <th scope="col" className="px-4 py-2.5">
                        Started
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-right">
                        Duration
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-right">
                        Cost
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.map((r) => (
                      <tr
                        key={r.id}
                        data-testid="execution-item"
                        className="transition-colors hover:bg-raised"
                      >
                        <td className="max-w-80 px-4 py-3">
                          <div className="flex items-center gap-2">
                            <Link
                              href={runHref(r.id)}
                              className="truncate font-medium hover:text-accent hover:underline"
                            >
                              {r.automationName}
                            </Link>
                            {r.demo && <DemoBadge />}
                          </div>
                          <p className="truncate text-xs text-subtle">{r.summary}</p>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge {...RUN_STATUS[r.status]} />
                        </td>
                        <td className="px-4 py-3 text-muted">
                          {r.triggeredBy === "SCHEDULE" ? "Schedule" : "Manual"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-muted">
                          <time
                            dateTime={r.startedAt ?? r.createdAt}
                            title={formatDateTime(r.startedAt ?? r.createdAt)}
                          >
                            {relative(r.startedAt ?? r.createdAt)}
                          </time>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-muted">
                          {duration(r.durationMs)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-muted">
                          {usd(r.costUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Async>
      </Card>
    </>
  );
}
