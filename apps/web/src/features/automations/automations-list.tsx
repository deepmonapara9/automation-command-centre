"use client";

import { useState } from "react";
import Link from "next/link";
import type { AutomationStatus } from "@acc/contracts";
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
  const toast = useToast();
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
          <ul className="divide-y divide-line">
            {q.data?.map((a) => {
              const lr = lastRun(a.id);
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/automations/${a.id}`}
                        className="font-medium hover:text-accent hover:underline"
                      >
                        {a.name}
                      </Link>
                      {a.demo && <DemoBadge />}
                    </div>
                    <p className="text-xs text-subtle">
                      {a.schedule
                        ? `${a.schedule.label} (${a.schedule.timezone})`
                        : "Runs on demand"}
                      {a.nextRunAt && ` · next ${relative(a.nextRunAt)}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge {...AUTOMATION_STATUS[a.status]} />
                    {lr ? (
                      <StatusBadge {...RUN_STATUS[lr.status]} />
                    ) : (
                      <span className="text-xs text-subtle">No runs</span>
                    )}
                  </div>
                  <div className="flex gap-1.5">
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
                    <LinkButton href={`/automations/${a.id}`} size="sm">
                      Open
                    </LinkButton>
                  </div>
                </li>
              );
            })}
          </ul>
        </Async>
      </Card>
    </>
  );
}
