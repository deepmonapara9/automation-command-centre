"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarClock, CheckCircle2, ExternalLink, PenLine, Send } from "lucide-react";
import {
  Async,
  Button,
  Card,
  CardHeader,
  EmptyState,
  LinkButton,
  Modal,
  PageHeader,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { useRunHref } from "@/hooks/use-run-href";
import { formatTime } from "@/lib/format";
import { PostLaterDialog } from "@/features/approvals/post-later";
import { calendarItems, groupByDay, type CalendarItem } from "./calendar-model";

const ICON = {
  scheduled: Send,
  review: CheckCircle2,
  run: CalendarClock,
  published: CheckCircle2,
} as const;

const TAG = {
  scheduled: "Post",
  review: "Needs you",
  run: "Automation",
  published: "Posted",
} as const;

export function CalendarScreen() {
  const toast = useToast();
  const runHref = useRunHref();
  const q = useQuery(async (r) => {
    const [automations, approvals, runs, posts] = await Promise.all([
      r.automations.list(),
      r.approvals.list(),
      r.runs.list(),
      r.analytics.posts(),
    ]);
    return { automations, approvals, runs, posts };
  }, []);
  const [moving, setMoving] = useState<CalendarItem | null>(null);
  const [cancelling, setCancelling] = useState<CalendarItem | null>(null);
  const [busy, setBusy] = useState(false);

  const now = new Date();
  const model = q.data ? calendarItems(now, q.data) : null;
  const upcoming = model ? groupByDay(model.upcoming, now) : [];
  const published = model ? groupByDay(model.published, now) : [];

  async function move(at: Date) {
    if (!moving?.approvalId) return;
    setBusy(true);
    const r = await repos.posts.reschedule(moving.approvalId, at.toISOString());
    setBusy(false);
    setMoving(null);
    r.ok ? toast.success("Moved.") : toast.error(r.message);
  }

  async function cancel() {
    if (!cancelling?.runId) return;
    setBusy(true);
    const r = await repos.runs.cancel(cancelling.runId);
    setBusy(false);
    setCancelling(null);
    r.ok ? toast.success("Cancelled. Nothing will be posted.") : toast.error(r.message);
  }

  function renderRow(it: CalendarItem) {
    const Icon = ICON[it.kind];
    return (
      <li
        key={it.id}
        data-testid="calendar-item"
        className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3.5"
      >
        <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-subtle" />
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-xs text-subtle">
            {TAG[it.kind]} · {it.kind === "review" ? "expires " : ""}
            {formatTime(it.at)}
          </p>
          <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm font-medium">
            {it.title}
          </p>
          {it.kind !== "review" && <p className="text-xs text-subtle">{it.detail}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {it.kind === "scheduled" && (
            <>
              <Button size="sm" onClick={() => setMoving(it)}>
                Move
              </Button>
              <Button size="sm" onClick={() => setCancelling(it)}>
                Cancel
              </Button>
              <Link
                href={runHref(it.runId!)}
                className="inline-flex min-h-8 items-center text-sm text-accent hover:underline"
              >
                Details
              </Link>
            </>
          )}
          {it.kind === "review" && (
            <LinkButton href={it.href!} size="sm" variant="primary">
              Review
            </LinkButton>
          )}
          {it.kind === "run" && (
            <LinkButton href={it.href!} size="sm">
              Open
            </LinkButton>
          )}
          {it.kind === "published" && it.href && (
            <a
              href={it.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-8 items-center gap-1 text-sm text-accent hover:underline"
            >
              View on X <ExternalLink aria-hidden className="size-3.5" />
            </a>
          )}
        </div>
      </li>
    );
  }

  const renderDays = (groups: ReturnType<typeof groupByDay>) => (
    <>
      {groups.map((g) => (
        <section key={g.day} aria-label={g.day}>
          <h3 className="border-t border-line bg-surface-2 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted first:border-t-0">
            {g.day}
          </h3>
          <ul className="divide-y divide-line">{g.items.map(renderRow)}</ul>
        </section>
      ))}
    </>
  );

  return (
    <>
      <PageHeader
        title="Calendar"
        description="Everything with a date: posts waiting for their time, drafts waiting for you, and automations about to run."
        actions={
          <LinkButton href="/compose" variant="primary">
            <PenLine aria-hidden className="size-4" /> Write a post
          </LinkButton>
        }
      />
      <div className="space-y-4">
        <Card>
          <CardHeader title="Coming up" />
          <Async
            query={q}
            empty={
              model && model.upcoming.length === 0 ? (
                <EmptyState
                  title="Nothing is coming up"
                  description="Write a post and schedule it, or create an automation with a schedule."
                  action={
                    <LinkButton href="/compose" size="sm" variant="primary">
                      Write a post
                    </LinkButton>
                  }
                />
              ) : undefined
            }
          >
            {renderDays(upcoming)}
          </Async>
        </Card>
        {model && model.published.length > 0 && (
          <Card>
            <CardHeader title="Recently posted" />
            {renderDays(published)}
          </Card>
        )}
      </div>

      <PostLaterDialog
        open={moving !== null}
        onOpenChange={(o) => !o && setMoving(null)}
        busy={busy}
        onChoose={move}
        title="Move this post"
        description="Choose a new time, using your device's clock."
        action="Move it"
      />
      <Modal
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title="Cancel this post?"
        description="Nothing will be posted. You can write it again any time."
      >
        <p className="whitespace-pre-wrap break-words rounded-lg border border-line bg-bg p-3 text-sm">
          {cancelling?.title}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setCancelling(null)}>Keep it</Button>
          <Button variant="danger" disabled={busy} onClick={cancel}>
            Cancel post
          </Button>
        </div>
      </Modal>
    </>
  );
}
