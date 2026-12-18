"use client";

import { useState } from "react";
import Link from "next/link";
import type { ExecutionStep, FailureExplanation } from "@acc/contracts";
import { CheckCircle2, Circle, CircleDashed, Loader2, MinusCircle, XCircle } from "lucide-react";
import {
  Async,
  Button,
  Card,
  CardHeader,
  DemoBadge,
  EmptyState,
  KeyValue,
  Mono,
  StatusBadge,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { parseDigest } from "@/lib/digest";
import { duration, formatDateTime, relative, usd } from "@/lib/format";
import { RUN_STATUS, STEP_STATUS } from "@/lib/status";

const STEP_ICON = {
  COMPLETED: <CheckCircle2 aria-hidden className="size-4 text-success" />,
  FAILED: <XCircle aria-hidden className="size-4 text-danger" />,
  RUNNING: <Loader2 aria-hidden className="size-4 text-accent" />,
  PENDING: <Circle aria-hidden className="size-4 text-subtle" />,
  SKIPPED: <MinusCircle aria-hidden className="size-4 text-subtle" />,
} as const;

function Json({ value }: { value: unknown }) {
  return (
    <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-bg p-2.5 font-mono text-xs text-muted">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function StepRow({ step, latest }: { step: ExecutionStep; latest: boolean }) {
  const s = STEP_STATUS[step.status];
  return (
    <li className="relative pl-7 before:absolute before:bottom-[-1rem] before:left-[7px] before:top-6 before:w-px before:bg-line last:before:hidden">
      <span className="absolute left-0 top-0.5">{STEP_ICON[step.status]}</span>
      <details className="group" open={step.status === "FAILED" && latest}>
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 rounded-md py-0.5">
          <span className="font-medium">{step.name}</span>
          {step.attempt > 1 && (
            <Mono className="rounded border border-line px-1 text-muted">
              attempt {step.attempt}
            </Mono>
          )}
          <StatusBadge tone={s.tone} label={s.label} />
          {!latest && <span className="text-xs text-subtle">earlier attempt, kept</span>}
          {step.startedAt && step.completedAt && (
            <Mono className="ml-auto text-muted">
              {duration(new Date(step.completedAt).getTime() - new Date(step.startedAt).getTime())}
            </Mono>
          )}
          <Mono
            className={step.startedAt && step.completedAt ? "text-subtle" : "ml-auto text-subtle"}
          >
            {step.type}
          </Mono>
        </summary>
        <div className="mt-2 space-y-2 pb-1">
          <p className="text-xs text-subtle">
            {step.startedAt ? `Started ${formatDateTime(step.startedAt)}` : "Not started"}
            {step.completedAt ? ` · finished ${formatDateTime(step.completedAt)}` : ""}
          </p>
          {step.error && (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-sm"
            >
              <Mono className="text-danger">{step.error.code}</Mono>
              <p className="mt-0.5">{step.error.message}</p>
            </div>
          )}
          <div>
            <p className="mb-1 text-xs font-medium text-muted">Input (sanitised)</p>
            {step.input ? (
              <Json value={step.input} />
            ) : (
              <p className="text-xs text-subtle">None yet.</p>
            )}
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-muted">Output (sanitised)</p>
            {step.output ? (
              <Json value={step.output} />
            ) : (
              <p className="text-xs text-subtle">None yet.</p>
            )}
          </div>
        </div>
      </details>
    </li>
  );
}

function Explanation({ e }: { e: FailureExplanation }) {
  return (
    <Card className="border-accent/30">
      <CardHeader title="Why it failed" action={<DemoBadge />} />
      <div className="space-y-3 p-4 text-sm">
        <p>{e.cause}</p>
        <div>
          <p className="mb-1 text-xs font-medium text-muted">Evidence</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {e.evidence.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-muted">What was kept</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {e.kept.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg border border-line bg-raised p-3">
          <p className="text-xs font-medium text-muted">Safe next step</p>
          <p className="mt-0.5">{e.nextStep}</p>
          <Link
            href="/integrations"
            className="mt-2 inline-block text-accent underline underline-offset-2"
          >
            Go to Integrations
          </Link>
        </div>
      </div>
    </Card>
  );
}

export function RunInspector({ runId }: { runId: string }) {
  const q = useQuery((r) => r.runs.get(runId), [runId]);
  const toast = useToast();
  const [explanation, setExplanation] = useState<FailureExplanation | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function act(
    name: string,
    fn: () => Promise<{ ok: boolean; message?: string }>,
    done: string,
  ) {
    setBusy(name);
    const res = await fn();
    setBusy(null);
    if (res.ok) toast.success(done);
    else toast.error(res.message ?? "That didn't work.");
  }

  return (
    <Async query={q} rows={6}>
      {!q.data ? (
        <EmptyState
          title="Run not found"
          description="It may have been removed, or the link is wrong."
        />
      ) : (
        (() => {
          const { run, steps } = q.data;
          const st = RUN_STATUS[run.status];
          const latestByKey = new Map<string, number>();
          steps.forEach((s) =>
            latestByKey.set(s.stepKey, Math.max(latestByKey.get(s.stepKey) ?? 0, s.attempt)),
          );
          const shown = explanation ?? null;
          const canExplain = run.status === "FAILED" && q.data.explanation != null;
          return (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={st.tone} label={st.label} />
                  {run.demo && <DemoBadge />}
                  <Mono className="text-subtle">{run.id}</Mono>
                </div>
                <p className="text-sm">{run.summary}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                {["QUEUED", "RUNNING", "WAITING_APPROVAL"].includes(run.status) && (
                  <Button
                    variant="danger"
                    disabled={busy === "cancel"}
                    onClick={() => act("cancel", () => repos.runs.cancel(run.id), "Run cancelled.")}
                  >
                    Cancel run
                  </Button>
                )}
                {run.status === "FAILED" && !repos.capabilities.retry && (
                  <p className="self-center text-xs text-muted">
                    {repos.capabilities.unavailableNote}
                  </p>
                )}
                {run.status === "FAILED" &&
                  repos.capabilities.retry &&
                  run.error?.code !== "PUBLISH_UNKNOWN" && (
                    <Button
                      variant="primary"
                      disabled={busy === "retry"}
                      onClick={() =>
                        act(
                          "retry",
                          () => repos.runs.retry(run.id),
                          "Retried from the failed step. Earlier work was reused.",
                        )
                      }
                    >
                      Retry from failed step
                    </Button>
                  )}
                {canExplain && (
                  <Button
                    disabled={busy === "explain"}
                    onClick={async () => {
                      setBusy("explain");
                      const res = await repos.runs.explain(run.id);
                      setBusy(null);
                      if (res.ok) setExplanation(res.value);
                      else toast.error(res.message);
                    }}
                  >
                    Explain this failure
                  </Button>
                )}
                {run.status === "WAITING_APPROVAL" && (
                  <Link
                    href="/approvals"
                    className="inline-flex min-h-10 items-center rounded-lg border border-line bg-raised px-3.5 text-sm hover:border-subtle"
                  >
                    Open approval
                  </Link>
                )}
              </div>

              {run.status === "FAILED" && run.error?.code === "PUBLISH_UNKNOWN" && (
                <SettleUnclear runId={run.id} />
              )}

              {run.error && (
                <div
                  role="alert"
                  className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm"
                >
                  <p className="font-medium text-danger">Failed at “{run.error.stepKey}”</p>
                  <p className="mt-0.5">{run.error.message}</p>
                  <p className="mt-1 text-muted">
                    Steps before it finished and their results are kept. Nothing was published
                    twice.
                  </p>
                </div>
              )}

              {shown && <Explanation e={shown} />}

              <Card>
                <CardHeader title="Summary" />
                <div className="p-4">
                  <KeyValue
                    items={[
                      [
                        "Automation",
                        <Link
                          key="a"
                          className="text-accent hover:underline"
                          href={`/automations/${run.automationId}`}
                        >
                          {run.automationName}
                        </Link>,
                      ],
                      ["Trigger", run.triggeredBy === "SCHEDULE" ? "Schedule" : "Manual"],
                      ["Plan version", `v${run.version}`],
                      [
                        "Started",
                        run.startedAt
                          ? `${formatDateTime(run.startedAt)} (${relative(run.startedAt)})`
                          : "Not started",
                      ],
                      ["Duration", duration(run.durationMs)],
                      [
                        "AI usage",
                        `${run.tokens.toLocaleString("en-US")} tokens · ${usd(run.costUsd)}`,
                      ],
                    ]}
                  />
                </div>
              </Card>

              <DigestResult steps={steps} />

              <Card>
                <CardHeader title="Steps" />
                {steps.length === 0 ? (
                  <EmptyState
                    title="No steps recorded"
                    description="This run was cancelled before any step started."
                  />
                ) : (
                  <ol className="space-y-4 p-4">
                    {steps.map((s) => (
                      <StepRow
                        key={s.id}
                        step={s}
                        latest={latestByKey.get(s.stepKey) === s.attempt}
                      />
                    ))}
                  </ol>
                )}
              </Card>
              <p className="flex items-center gap-1.5 text-xs text-subtle">
                <CircleDashed aria-hidden className="size-3.5" /> Web text is shown as plain text
                and treated as data, never as instructions.
              </p>
            </div>
          );
        })()
      )}
    </Async>
  );
}

/**
 * X did not say whether the post went out, so nothing retries on its own. A person looks at the
 * account and says what they found.
 */
function SettleUnclear({ runId }: { runId: string }) {
  const toast = useToast();
  const account = useQuery((r) => r.integrations.list(), []);
  const handle = account.data?.find((i) => i.provider === "x")?.accountLabel?.replace(/^@/, "");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);

  async function answer(outcome: "posted" | "not_posted") {
    setBusy(true);
    const res = await repos.runs.resolvePublish(
      runId,
      outcome,
      outcome === "posted" ? url : undefined,
    );
    setBusy(false);
    if (res.ok) {
      toast.success(
        outcome === "posted"
          ? "Recorded as published."
          : "Recorded as not posted. You can retry now.",
      );
    } else toast.error(res.message);
  }

  return (
    <Card className="border-warning/40">
      <CardHeader title="Check X before doing anything else" />
      <div className="space-y-3 p-4 text-sm">
        <p>
          X did not say whether this post went out, so nothing was retried. Posting again could make
          a duplicate. Look at the account and tell me what you find.
        </p>
        {handle && (
          <a
            href={`https://x.com/${handle}`}
            target="_blank"
            rel="noreferrer"
            className="inline-block text-accent underline underline-offset-2"
          >
            Open @{handle} on X
          </a>
        )}
        <div className="space-y-1.5">
          <label htmlFor="post-url" className="text-xs font-medium text-muted">
            If it is there, paste its link (optional)
          </label>
          <input
            id="post-url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://x.com/yourname/status/123…"
            className="min-h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm placeholder:text-subtle hover:border-subtle"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy} onClick={() => answer("posted")}>
            It is there: mark as published
          </Button>
          <Button disabled={busy} onClick={() => answer("not_posted")}>
            It is not there: allow a retry
          </Button>
        </div>
      </div>
    </Card>
  );
}

/**
 * What a digest or report run produced. It is saved in the run's steps, and without this it would be
 * buried in raw step output. Runs that ask for approval show their draft on the Approvals screen instead.
 */
function DigestResult({ steps }: { steps: ExecutionStep[] }) {
  if (steps.some((s) => s.type === "approval.request")) return null;
  const done = steps
    .filter((s) => s.type === "content.generate" && s.status === "COMPLETED")
    .sort((a, b) => b.attempt - a.attempt)[0];
  const text = typeof done?.output?.text === "string" ? done.output.text : "";
  const digest = text ? parseDigest(text) : null;
  if (!digest) return null;
  return (
    <Card>
      <CardHeader title="Result" />
      <div className="space-y-2 p-4 text-sm">
        <p className="font-medium">{digest.heading}</p>
        {digest.items.length === 0 ? (
          <p className="text-muted">Nothing met the bar this time.</p>
        ) : (
          <ul className="list-disc space-y-1.5 pl-5">
            {digest.items.map((item) => (
              <li key={item.title + (item.url ?? "")}>
                {item.url ? (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-accent underline underline-offset-2"
                  >
                    {item.title}
                  </a>
                ) : (
                  item.title
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-subtle">
          Saved with this run. Nothing was sent or posted anywhere.
        </p>
      </div>
    </Card>
  );
}
