"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { Approval, ApprovalDetail } from "@acc/contracts";
import { containsLink, validateDraft, xLength, xPostCostUsd, X_POST_LIMIT } from "@acc/contracts";
import { ArrowLeft, ExternalLink } from "lucide-react";
import {
  Async,
  Button,
  Card,
  CardHeader,
  DemoBadge,
  EmptyState,
  Field,
  KeyValue,
  Modal,
  PageHeader,
  StatusBadge,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { useRunHref } from "@/hooks/use-run-href";
import { cn } from "@/lib/cn";
import { formatDateTime, relative, usd } from "@/lib/format";
import { APPROVAL_STATUS } from "@/lib/status";
import { PostLaterDialog } from "./post-later";

export function ApprovalsScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const list = useQuery((r) => r.approvals.list(), []);
  const [tab, setTab] = useState<"PENDING" | "PAST">("PENDING");
  const selectedId = params.get("id");

  const pending = list.data?.filter((a) => a.status === "PENDING") ?? [];
  const past = list.data?.filter((a) => a.status !== "PENDING") ?? [];
  const shown = tab === "PENDING" ? pending : past;

  const select = (id: string | null) =>
    router.replace(id ? `/approvals?id=${id}` : "/approvals", { scroll: false });

  return (
    <>
      <PageHeader
        title="Approvals"
        description="Nothing is published until you approve it. Pending items expiring soonest come first."
      />
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <Card className={cn(selectedId && "hidden lg:block")}>
          <div
            role="tablist"
            aria-label="Approval status"
            className="flex gap-1 border-b border-line p-2"
          >
            {(["PENDING", "PAST"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  "min-h-9 flex-1 rounded-lg px-3 text-sm",
                  tab === t ? "bg-raised font-medium" : "text-muted hover:text-fg",
                )}
              >
                {t === "PENDING"
                  ? `Pending (${pending.length})`
                  : `Past decisions (${past.length})`}
              </button>
            ))}
          </div>
          <Async
            query={list}
            empty={
              shown.length === 0 ? (
                <EmptyState
                  title={tab === "PENDING" ? "All caught up" : "No past decisions"}
                  description={
                    tab === "PENDING"
                      ? "Nothing is waiting for your approval."
                      : "Decisions you make will appear here."
                  }
                />
              ) : undefined
            }
          >
            <ul className="divide-y divide-line">
              {shown.map((a) => (
                <li key={a.id}>
                  <button
                    onClick={() => select(a.id)}
                    aria-current={selectedId === a.id}
                    className={cn(
                      "block w-full px-4 py-3 text-left hover:bg-raised/50",
                      selectedId === a.id && "bg-raised",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{a.automationName}</span>
                      <StatusBadge {...APPROVAL_STATUS[a.status]} />
                    </span>
                    <span className="mt-0.5 block text-xs text-subtle">
                      {a.status === "PENDING"
                        ? `Expires ${relative(a.expiresAt)}`
                        : `Decided ${relative(a.reviewedAt ?? a.expiresAt)}`}{" "}
                      · {a.targetAccount}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Async>
        </Card>

        <div className={cn(!selectedId && "hidden lg:block")}>
          {selectedId ? (
            <Detail key={selectedId} id={selectedId} onBack={() => select(null)} />
          ) : (
            <Card>
              <EmptyState
                title="Select an approval"
                description="Choose one from the list to review the draft, its sources and the account it will post from."
              />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const q = useQuery((r) => r.approvals.get(id), [id]);
  return (
    <>
      <button
        onClick={onBack}
        className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg lg:hidden"
      >
        <ArrowLeft aria-hidden className="size-4" /> All approvals
      </button>
      <Async query={q} rows={6}>
        {q.data ? (
          <Review key={`${q.data.draft.id}-${q.data.draft.revision}`} detail={q.data} />
        ) : (
          <Card>
            <EmptyState
              title="Approval not found"
              description="It may have been removed, or the link is wrong."
            />
          </Card>
        )}
      </Async>
    </>
  );
}

function Review({ detail }: { detail: ApprovalDetail }) {
  const { approval: a, draft: d } = detail;
  const toast = useToast();
  const runHref = useRunHref();
  const [text, setText] = useState(d.text);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [laterOpen, setLaterOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const pending = a.status === "PENDING";
  const problems = validateDraft(text);
  const len = xLength(text);
  const hasLink = containsLink(text);
  const edited = text !== d.originalText;

  async function save(): Promise<boolean> {
    if (text === d.text) return true;
    const r = await repos.approvals.editDraft(d.id, text);
    if (!r.ok) {
      toast.error(r.message);
      return false;
    }
    return true;
  }

  async function approve(publishAt?: Date) {
    setBusy(true);
    setProblem(null);
    // Approving sends the revision it saw. If the draft changed meanwhile it gets a 409 with the latest.
    let revision = d.revision;
    if (text !== d.text) {
      const s = await repos.approvals.editDraft(d.id, text);
      if (!s.ok) {
        setBusy(false);
        toast.error(s.message);
        return;
      }
      revision = s.value.revision;
    }
    const r = await repos.approvals.approve(a.id, {
      revision,
      text,
      publishAt: publishAt?.toISOString(),
    });
    setBusy(false);
    setLaterOpen(false);
    if (r.ok && publishAt)
      toast.success(
        `Approved. It will be posted at ${publishAt.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}.`,
      );
    else if (r.ok)
      toast.success(
        a.demo
          ? "Approved. In this demo nothing is really posted."
          : "Approved. It will publish once the run engine is live.",
      );
    else if (r.error === "stale") {
      setProblem("The draft changed since you opened it. The latest version is now shown.");
      toast.error(r.message);
    } else {
      setProblem(r.message);
      toast.error(r.message);
    }
  }

  async function reject() {
    setBusy(true);
    const r = await repos.approvals.reject(a.id, reason);
    setBusy(false);
    setRejectOpen(false);
    r.ok ? toast.success("Rejected. Nothing was published.") : toast.error(r.message);
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title={a.automationName}
          action={
            <div className="flex items-center gap-2">
              {a.demo && <DemoBadge />}
              <StatusBadge {...APPROVAL_STATUS[a.status]} />
            </div>
          }
        />
        <div className="space-y-4 p-4">
          <KeyValue
            items={[
              ["Action", a.action],
              ...(a.draftedBy ? [["Drafted by", a.draftedBy] as [string, string]] : []),
              [
                "Posts from",
                <span key="t" className="font-mono">
                  {a.targetAccount}
                </span>,
              ],
              ["Expires", `${formatDateTime(a.expiresAt)} (${relative(a.expiresAt)})`],
              ...(a.publishAfter
                ? [["Set to post at", formatDateTime(a.publishAfter)] as [string, string]]
                : []),
              [
                "Run",
                <Link key="r" href={runHref(a.runId)} className="text-accent hover:underline">
                  Open run
                </Link>,
              ],
              ...(a.reviewedAt
                ? [["Decided", formatDateTime(a.reviewedAt)] as [string, string]]
                : []),
              ...(a.note ? [["Reason", a.note] as [string, string]] : []),
            ]}
          />

          {pending && (d.alternatives?.length ?? 0) > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted">
                Other options from the same sources
              </p>
              <ul className="space-y-2">
                {d.alternatives!.map((o) => (
                  <li key={o.label} className="rounded-lg border border-line bg-surface p-3">
                    <p className="text-xs font-medium text-muted">{o.label}</p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm">{o.text}</p>
                    <Button
                      size="sm"
                      className="mt-2"
                      disabled={text === o.text}
                      onClick={() => setText(o.text)}
                    >
                      {text === o.text ? "In the editor" : "Use this one"}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {pending ? (
            <Field
              label="Draft post"
              htmlFor="draft-text"
              error={problems[0]?.message ?? null}
              hint={edited ? "Edited from the original draft." : "You can edit before approving."}
            >
              <textarea
                id="draft-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={6}
                aria-invalid={problems.length > 0}
                aria-describedby="draft-count"
                className="w-full rounded-lg border border-line bg-bg p-3 text-sm hover:border-subtle"
              />
              <p
                id="draft-count"
                aria-live="polite"
                className={cn(
                  "text-right font-mono text-xs",
                  len > X_POST_LIMIT ? "text-danger" : "text-muted",
                )}
              >
                {len} / {X_POST_LIMIT}
              </p>
            </Field>
          ) : (
            <div>
              <p className="mb-1 text-xs font-medium text-muted">
                {a.approvedText ? "Approved version" : "Draft"}
              </p>
              <p className="whitespace-pre-wrap break-words rounded-lg border border-line bg-bg p-3 text-sm">
                {a.approvedText ?? d.text}
              </p>
              {a.approvedText && a.approvedText !== d.originalText && (
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer text-muted">Original draft</summary>
                  <p className="mt-1 whitespace-pre-wrap break-words rounded-lg border border-line bg-bg p-3 text-muted">
                    {d.originalText}
                  </p>
                </details>
              )}
              {d.postUrl && (
                <p className="mt-2 flex items-center gap-1.5 text-sm">
                  <ExternalLink aria-hidden className="size-3.5" />{" "}
                  {a.demo ? "Demo post link:" : "Post link:"}{" "}
                  <span className="font-mono text-xs text-muted">{d.postUrl}</span>
                </p>
              )}
            </div>
          )}

          {pending && (
            <p
              className={cn(
                "rounded-lg border p-2.5 text-xs",
                hasLink ? "border-warning/30 bg-warning/10 text-warning" : "border-line text-muted",
              )}
            >
              X API cost for this post: <span className="font-mono">{usd(xPostCostUsd(text))}</span>
              {hasLink ? " (a link raises the cost from $0.015 to $0.20)." : "."}
            </p>
          )}

          {problem && (
            <p
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-sm text-danger"
            >
              {problem}
            </p>
          )}

          {pending ? (
            <div className="flex flex-wrap justify-end gap-2 max-md:fixed max-md:inset-x-0 max-md:bottom-[calc(4rem+env(safe-area-inset-bottom))] max-md:z-20 max-md:flex-nowrap max-md:border-t max-md:border-line max-md:bg-surface/95 max-md:p-3 max-md:backdrop-blur">
              <Button
                className="max-md:hidden"
                onClick={async () => {
                  if (await save()) toast.success("Draft saved.");
                }}
                disabled={busy || text === d.text}
              >
                Save draft
              </Button>
              <Button variant="danger" onClick={() => setRejectOpen(true)} disabled={busy}>
                Reject
              </Button>
              <Button onClick={() => setLaterOpen(true)} disabled={busy || problems.length > 0}>
                Post later
              </Button>
              <Button
                variant="primary"
                className="max-md:flex-1"
                onClick={() => void approve()}
                disabled={busy || problems.length > 0}
              >
                {a.demo ? "Approve and publish" : "Approve"}
              </Button>
            </div>
          ) : a.status === "EXPIRED" ? (
            <p className="text-sm text-muted">
              This approval expired. Nothing was published and it cannot be approved now.
            </p>
          ) : null}
        </div>
      </Card>

      <Card>
        <CardHeader title="Sources behind this draft" />
        {d.sources.length === 0 ? (
          <EmptyState title="No sources" description="This draft was not based on saved sources." />
        ) : (
          <ul className="divide-y divide-line">
            {d.sources.map((s) => (
              <li key={s.url} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm">{s.title}</p>
                  <p className="break-all font-mono text-xs text-subtle">
                    {s.url} · {s.date}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span
                    className="font-mono text-xs text-muted"
                    title="Relevance, recency and reliability"
                  >
                    score {s.score.toFixed(2)}
                  </span>
                  <SourceButtons url={s.url} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <PostLaterDialog
        open={laterOpen}
        onOpenChange={setLaterOpen}
        busy={busy}
        onChoose={(at) => void approve(at)}
      />

      <Modal
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        title="Reject this draft?"
        description="The run ends and nothing is published. A reason is optional."
      >
        <Field label="Reason (optional)" htmlFor="reject-reason">
          <textarea
            id="reject-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-line bg-bg p-3 text-sm hover:border-subtle"
          />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setRejectOpen(false)}>Cancel</Button>
          <Button variant="danger" disabled={busy} onClick={reject}>
            Reject draft
          </Button>
        </div>
      </Modal>
    </div>
  );
}

export type { Approval };

/** Mark the site behind a source: never use it again, or rank it a little higher. */
function SourceButtons({ url }: { url: string }) {
  const toast = useToast();
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
  const mark = async (kind: "blocked" | "preferred") => {
    const r = await repos.sources.set(host, kind);
    r.ok
      ? toast.success(
          kind === "blocked"
            ? `${host} will not be used again.`
            : `${host} will be ranked a little higher.`,
        )
      : toast.error(r.message);
  };
  return (
    <div className="flex gap-1.5">
      <Button size="sm" onClick={() => void mark("preferred")} aria-label={`Good source: ${host}`}>
        Good source
      </Button>
      <Button
        size="sm"
        variant="danger"
        onClick={() => void mark("blocked")}
        aria-label={`Never use ${host}`}
      >
        Never use
      </Button>
    </div>
  );
}
