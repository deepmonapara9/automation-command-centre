import type { Approval, Automation, PostResult, Run } from "@acc/contracts";

export type CalendarItem = {
  id: string;
  kind: "scheduled" | "review" | "run" | "published";
  at: string;
  title: string;
  detail: string;
  approvalId?: string;
  runId?: string;
  href?: string;
};

/**
 * Everything with a date, in one list: posts waiting for their time, drafts waiting for a
 * decision, automation runs about to start, and posts already out. Cancelled and finished
 * runs are left out of the future.
 */
export function calendarItems(
  now: Date,
  data: { automations: Automation[]; approvals: Approval[]; runs: Run[]; posts: PostResult[] },
): { upcoming: CalendarItem[]; published: CalendarItem[] } {
  const t = now.getTime();
  const live = new Set(
    data.runs.filter((r) => r.status === "QUEUED" || r.status === "RUNNING").map((r) => r.id),
  );
  const upcoming: CalendarItem[] = [];

  for (const a of data.approvals) {
    if (a.status === "APPROVED" && a.publishAfter && live.has(a.runId)) {
      upcoming.push({
        id: `s-${a.id}`,
        kind: "scheduled",
        at: a.publishAfter,
        title: a.approvedText ?? "Approved post",
        detail: a.automationName,
        approvalId: a.id,
        runId: a.runId,
      });
    } else if (a.status === "PENDING" && new Date(a.expiresAt).getTime() > t) {
      upcoming.push({
        id: `r-${a.id}`,
        kind: "review",
        at: a.expiresAt,
        title: `Draft from ${a.automationName} needs your decision`,
        detail: "Expires",
        href: `/approvals?id=${a.id}`,
      });
    }
  }
  for (const a of data.automations) {
    if (a.status === "ACTIVE" && a.nextRunAt && a.schedule) {
      upcoming.push({
        id: `a-${a.id}`,
        kind: "run",
        at: a.nextRunAt,
        title: a.name,
        detail: a.schedule.label,
        href: `/automations/${a.id}`,
      });
    }
  }
  upcoming.sort((x, y) => x.at.localeCompare(y.at));

  const published = data.posts
    .filter((p) => p.publishedAt)
    .map<CalendarItem>((p) => ({
      id: `p-${p.draftId}`,
      kind: "published",
      at: p.publishedAt!,
      title: p.text,
      detail: p.automationName,
      href: p.url ?? undefined,
    }))
    .sort((x, y) => y.at.localeCompare(x.at))
    .slice(0, 20);

  return { upcoming, published };
}

/** Groups items under a heading per local day, keeping their order. */
export function groupByDay(
  items: CalendarItem[],
  now: Date,
  tz?: string,
): { day: string; items: CalendarItem[] }[] {
  const key = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: tz });
  const today = key(now);
  const tomorrow = key(new Date(now.getTime() + 86_400_000));
  const yesterday = key(new Date(now.getTime() - 86_400_000));
  const out: { day: string; items: CalendarItem[] }[] = [];
  for (const it of items) {
    const d = new Date(it.at);
    const k = key(d);
    const label =
      k === today
        ? "Today"
        : k === tomorrow
          ? "Tomorrow"
          : k === yesterday
            ? "Yesterday"
            : d.toLocaleDateString(undefined, {
                weekday: "long",
                day: "numeric",
                month: "short",
                timeZone: tz,
              });
    const last = out[out.length - 1];
    if (last && last.day === label) last.items.push(it);
    else out.push({ day: label, items: [it] });
  }
  return out;
}
