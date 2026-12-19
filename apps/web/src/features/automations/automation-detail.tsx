"use client";

import { useState } from "react";
import Link from "next/link";
import { ResearchSettings, SourceLists } from "./research-settings";
import { useRouter } from "next/navigation";
import {
  Async,
  Button,
  Card,
  CardHeader,
  DemoBadge,
  EmptyState,
  KeyValue,
  LinkButton,
  Modal,
  Mono,
  PageHeader,
  StatusBadge,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { useRunHref } from "@/hooks/use-run-href";
import { duration, formatDateTime, relative } from "@/lib/format";
import { AUTOMATION_STATUS, RUN_STATUS } from "@/lib/status";

export function AutomationDetail({ id }: { id: string }) {
  const q = useQuery((r) => r.automations.get(id), [id]);
  const toast = useToast();
  const router = useRouter();
  const runHref = useRunHref();
  const [pauseOpen, setPauseOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [policy, setPolicy] = useState<"finish" | "cancel">("finish");

  const d = q.data;
  const a = d?.automation;
  const live = d?.runs.some((r) => ["QUEUED", "RUNNING", "WAITING_APPROVAL"].includes(r.status));

  return (
    <Async query={q} rows={6}>
      {!d || !a ? (
        <EmptyState
          title="Automation not found"
          description="It may have been removed, or the link is wrong."
          action={
            <LinkButton href="/automations" size="sm">
              Back to automations
            </LinkButton>
          }
        />
      ) : (
        <>
          <PageHeader
            title={a.name}
            description={a.description}
            actions={
              <>
                {(a.status === "ACTIVE" || a.status === "PAUSED") && (
                  <Button
                    variant="primary"
                    disabled={!repos.capabilities.runNow}
                    title={
                      repos.capabilities.runNow ? undefined : repos.capabilities.unavailableNote
                    }
                    onClick={async () => {
                      const r = await repos.automations.runNow(a.id);
                      if (r.ok) toast.success(`Run started: ${r.value.summary}`);
                      else toast.error(r.message);
                    }}
                  >
                    Run now
                  </Button>
                )}
                {a.status === "ACTIVE" && (
                  <Button onClick={() => (live ? setPauseOpen(true) : void doPause("finish"))}>
                    Pause
                  </Button>
                )}
                {a.status === "PAUSED" && (
                  <Button
                    onClick={async () => {
                      const r = await repos.automations.resume(a.id);
                      r.ok
                        ? toast.success("Resumed. Missed runs are not replayed.")
                        : toast.error(r.message);
                    }}
                  >
                    Resume
                  </Button>
                )}
                {a.status !== "ARCHIVED" && (
                  <Button variant="danger" onClick={() => setArchiveOpen(true)}>
                    Archive
                  </Button>
                )}
              </>
            }
          />
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <StatusBadge {...AUTOMATION_STATUS[a.status]} />
            {a.demo && <DemoBadge />}
            {a.status === "DRAFT" && (
              <p className="text-xs text-muted">
                This automation is a draft: it cannot run until its integration exists.
              </p>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            <div className="space-y-4">
              <Card>
                <CardHeader title="Trigger and schedule" />
                <div className="p-4">
                  <KeyValue
                    items={[
                      ["Trigger", a.triggerType === "SCHEDULE" ? "On a schedule" : "Manual"],
                      ["Schedule", a.schedule ? `${a.schedule.label}` : "—"],
                      ["Time zone", a.schedule?.timezone ?? "—"],
                      [
                        "Next run",
                        a.nextRunAt
                          ? `${formatDateTime(a.nextRunAt)} (${relative(a.nextRunAt)})`
                          : a.status === "PAUSED"
                            ? "Paused: no future runs"
                            : "—",
                      ],
                      [
                        "Last run",
                        d.runs[0]
                          ? `${formatDateTime(d.runs[0].createdAt)} · ${RUN_STATUS[d.runs[0].status].label}`
                          : "Never",
                      ],
                      [
                        "Plan version",
                        a.activeVersion ? `v${a.activeVersion} (active)` : "Not activated",
                      ],
                    ]}
                  />
                </div>
              </Card>
              <Card>
                <CardHeader title="Plan" />
                <ol className="space-y-3 p-4">
                  {d.plan.steps.map((s, i) => (
                    <li key={s.key} className="flex gap-3">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line font-mono text-xs text-muted">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium capitalize">{s.key}</p>
                        <Mono className="text-subtle">{s.type}</Mono>
                        {s.type === "approval.request" && (
                          <p className="text-xs text-warning">
                            Approval point: you decide before anything is published.
                          </p>
                        )}
                        {s.type === "x.publish" && (
                          <p className="text-xs text-muted">
                            Acts outside the product. Only runs after approval.
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              </Card>
              {a.status !== "ARCHIVED" && (
                <ResearchSettings key={d.plan.version} automationId={a.id} plan={d.plan} />
              )}
              <SourceLists />
            </div>

            <Card>
              <CardHeader title="Run history" />
              {d.runs.length === 0 ? (
                <EmptyState title="No runs yet" description="Run it once to see how it behaves." />
              ) : (
                <ul className="divide-y divide-line">
                  {d.runs.map((r) => (
                    <li key={r.id}>
                      <Link
                        href={runHref(r.id)}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-raised/50"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm">{r.summary}</span>
                          <span className="block text-xs text-subtle">
                            {formatDateTime(r.createdAt)} ·{" "}
                            {r.triggeredBy === "SCHEDULE" ? "Schedule" : "Manual"} ·{" "}
                            {duration(r.durationMs)}
                          </span>
                        </span>
                        <StatusBadge {...RUN_STATUS[r.status]} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Modal
            open={pauseOpen}
            onOpenChange={setPauseOpen}
            title="Pause this automation?"
            description="Pausing stops future runs. A run is in progress: choose what happens to it."
          >
            <fieldset className="space-y-2 text-sm">
              <legend className="sr-only">Current run</legend>
              {(["finish", "cancel"] as const).map((v) => (
                <label
                  key={v}
                  className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 hover:border-subtle"
                >
                  <input
                    type="radio"
                    name="policy"
                    checked={policy === v}
                    onChange={() => setPolicy(v)}
                    className="accent-[#a78bfa]"
                  />
                  {v === "finish" ? "Let the current run finish" : "Cancel the current run"}
                </label>
              ))}
            </fieldset>
            <div className="mt-4 flex justify-end gap-2">
              <Button onClick={() => setPauseOpen(false)}>Keep running</Button>
              <Button
                variant="primary"
                onClick={() => {
                  setPauseOpen(false);
                  void doPause(policy);
                }}
              >
                Pause
              </Button>
            </div>
          </Modal>
          <Modal
            open={archiveOpen}
            onOpenChange={setArchiveOpen}
            title="Archive this automation?"
            description="It stops running and leaves the active list. Its history is kept."
          >
            <div className="flex justify-end gap-2">
              <Button onClick={() => setArchiveOpen(false)}>Cancel</Button>
              <Button
                variant="danger"
                onClick={async () => {
                  setArchiveOpen(false);
                  const r = await repos.automations.archive(a.id);
                  if (r.ok) {
                    toast.success("Archived. History is kept.");
                    router.push("/automations");
                  } else toast.error(r.message);
                }}
              >
                Archive
              </Button>
            </div>
          </Modal>
        </>
      )}
    </Async>
  );

  async function doPause(p: "finish" | "cancel") {
    const r = await repos.automations.pause(id, p);
    r.ok ? toast.success("Paused. No future runs will start.") : toast.error(r.message);
  }
}
