"use client";

import { useState } from "react";
import type { EventCategory } from "@acc/contracts";
import { Async, Button, Card, EmptyState, Input, PageHeader, Select } from "@/components/ui";
import { useQuery } from "@/hooks/use-query";
import { EventList } from "./event-list";
import { ExportMenu } from "@/components/export-menu";
import { toCsv, toJson } from "@/lib/export";
import { ViewTabs } from "@/features/executions/view-tabs";

export function ActivityScreen() {
  const [automationId, setAutomationId] = useState("");
  const [category, setCategory] = useState<EventCategory | "">("");
  const [status, setStatus] = useState<"" | "failed" | "ok">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const autos = useQuery((r) => r.automations.list(), []);
  const q = useQuery(
    (r) =>
      r.events.list({
        automationId: automationId || undefined,
        category: category || undefined,
        status: status || undefined,
        from: from || undefined,
        to: to || undefined,
      }),
    [automationId, category, status, from, to],
  );

  const filtered = !!(automationId || category || status || from || to);
  const clear = () => {
    setAutomationId("");
    setCategory("");
    setStatus("");
    setFrom("");
    setTo("");
  };

  return (
    <>
      <PageHeader
        title="Executions"
        description="One timeline of everything that happened across all automations, newest first."
        actions={
          <ExportMenu
            count={q.data?.length ?? 0}
            files={[
              {
                label: "Download CSV",
                filename: "activity-{date}.csv",
                mime: "text/csv",
                build: () =>
                  toCsv(
                    ["Time", "Automation", "Run id", "Type", "Message"],
                    (q.data ?? []).map((e) => [
                      e.occurredAt,
                      e.automationName,
                      e.runId,
                      e.type,
                      e.message,
                    ]),
                  ),
              },
              {
                label: "Download JSON",
                filename: "activity-{date}.json",
                mime: "application/json",
                build: () => toJson(q.data ?? []),
              },
            ]}
          />
        }
      />
      <ViewTabs />
      <form
        className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6"
        onSubmit={(e) => e.preventDefault()}
        aria-label="Filter activity"
      >
        <div className="col-span-2 md:col-span-1">
          <label htmlFor="f-auto" className="mb-1 block text-xs font-medium text-muted">
            Automation
          </label>
          <Select
            id="f-auto"
            value={automationId}
            onChange={(e) => setAutomationId(e.target.value)}
          >
            <option value="">All</option>
            {autos.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="f-type" className="mb-1 block text-xs font-medium text-muted">
            Type
          </label>
          <Select
            id="f-type"
            value={category}
            onChange={(e) => setCategory(e.target.value as EventCategory | "")}
          >
            <option value="">All types</option>
            <option value="automation">Automation</option>
            <option value="run">Run</option>
            <option value="step">Step</option>
            <option value="approval">Approval</option>
            <option value="draft">Draft</option>
          </Select>
        </div>
        <div>
          <label htmlFor="f-status" className="mb-1 block text-xs font-medium text-muted">
            Status
          </label>
          <Select
            id="f-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as "" | "failed" | "ok")}
          >
            <option value="">Any</option>
            <option value="failed">Failed or rejected</option>
            <option value="ok">Without problems</option>
          </Select>
        </div>
        <div>
          <label htmlFor="f-from" className="mb-1 block text-xs font-medium text-muted">
            From
          </label>
          <Input id="f-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label htmlFor="f-to" className="mb-1 block text-xs font-medium text-muted">
            To
          </label>
          <Input id="f-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex items-end">
          <Button onClick={clear} disabled={!filtered} className="w-full">
            Clear filters
          </Button>
        </div>
      </form>

      <Card>
        <Async
          query={q}
          empty={
            q.data?.length === 0 ? (
              <EmptyState
                title={filtered ? "No events match these filters" : "No activity yet"}
                description={
                  filtered ? "Try widening the filters." : "Events appear here as automations run."
                }
                action={
                  filtered ? (
                    <Button size="sm" onClick={clear}>
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            ) : undefined
          }
          rows={8}
        >
          <p className="border-b border-line px-4 py-2 text-xs text-subtle" aria-live="polite">
            {q.data?.length} events
          </p>
          <EventList events={q.data ?? []} />
        </Async>
      </Card>
    </>
  );
}
