import type {
  AnalyticsData,
  AnalyticsPeriod,
  Approval,
  Automation,
  AutomationEvent,
  ContentDraft,
  DashboardData,
  EventFilter,
  Plan,
  Repositories,
  Result,
  Run,
  ApprovalDecisionError,
  SourcePreference,
} from "@acc/contracts";
import {
  containsLink,
  eventCategory,
  spendState,
  validateDraft,
  xPostCostUsd,
} from "@acc/contracts";
import { ago, now, tick, D, M } from "./clock";
import { formatDateTime } from "@/lib/format";
import { store } from "./store";
import { X_SCOPES_LIST } from "./seed";

const ok = <T>(value: T) => ({ ok: true as const, value });
const fail = <E extends string = string>(error: E, message: string): Result<never, E> => ({
  ok: false,
  error,
  message,
});
const delay = () => Promise.resolve();
const iso = () => now().toISOString();

const S = () => store.state;

/** Approvals past their expiry read as EXPIRED, and are settled that way. */
function settleExpired(): void {
  const t = now().getTime();
  for (const a of S().approvals) {
    if (a.status === "PENDING" && new Date(a.expiresAt).getTime() <= t) {
      a.status = "EXPIRED";
      const d = S().drafts.find((x) => x.id === a.draftId);
      if (d) d.status = "REJECTED";
      const run = S().runs.find((r) => r.id === a.runId);
      if (run && run.status === "WAITING_APPROVAL") {
        run.status = "CANCELLED";
        run.summary = "Approval expired. Nothing was published.";
        run.completedAt = a.expiresAt;
        for (const s of S().steps.filter((x) => x.runId === run.id && x.status === "RUNNING")) {
          s.status = "COMPLETED";
          s.completedAt = a.expiresAt;
        }
      }
      store.addEvent({
        automationId: a.automationId,
        automationName: a.automationName,
        runId: a.runId,
        sequence: 80,
        type: "approval.expired",
        occurredAt: a.expiresAt,
        message: "Approval expired. Nothing was published.",
        payload: { approvalId: a.id },
      });
    }
  }
}

function emit(
  a: { id: string; name: string },
  runId: string | null,
  type: AutomationEvent["type"],
  message: string,
  payload: Record<string, unknown> = {},
) {
  const seq = runId ? S().events.filter((e) => e.runId === runId).length + 1 : null;
  store.addEvent({
    automationId: a.id,
    automationName: a.name,
    runId,
    sequence: seq,
    type,
    occurredAt: iso(),
    message,
    payload,
  });
}

function autoName(id: string): { id: string; name: string } {
  const a = S().automations.find((x) => x.id === id);
  return { id, name: a?.name ?? id };
}

function nextRunFor(a: Automation): string | null {
  if (a.triggerType !== "SCHEDULE" || a.status !== "ACTIVE") return null;
  const d = new Date(now().getTime() + D);
  d.setUTCHours(3, 30, 0, 0);
  return d.toISOString();
}

function finishRun(run: Run, status: Run["status"], summary: string) {
  run.status = status;
  run.summary = summary;
  run.completedAt = iso();
  if (run.startedAt)
    run.durationMs = Math.max(0, now().getTime() - new Date(run.startedAt).getTime());
}

const automations: Repositories["automations"] = {
  async list(filter) {
    await delay();
    const q = filter?.query?.trim().toLowerCase();
    return S()
      .automations.filter((a) => a.templateId !== COMPOSE_TEMPLATE)
      .filter((a) => (filter?.status ? a.status === filter.status : true))
      .filter((a) => (q ? `${a.name} ${a.description}`.toLowerCase().includes(q) : true))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async get(id) {
    await delay();
    const automation = S().automations.find((a) => a.id === id);
    if (!automation) return null;
    const plan = S().plans[id] as Plan;
    const runs = S()
      .runs.filter((r) => r.automationId === id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { automation, plan, runs };
  },
  async templates() {
    return S().templates;
  },
  async create(input) {
    const tpl = S().templates.find((t) => t.id === input.templateId);
    if (!tpl) return fail("not_found", "Template not found.");
    if (!input.name.trim()) return fail("invalid", "Give the automation a name.");
    if (input.triggerType === "SCHEDULE" && !input.schedule)
      return fail("invalid", "Choose a schedule.");
    tick();
    const id = store.id("auto");
    const a: Automation = {
      id,
      name: input.name.trim(),
      description: tpl.description,
      status: "ACTIVE",
      triggerType: input.triggerType,
      schedule: input.triggerType === "SCHEDULE" ? input.schedule : null,
      templateId: tpl.id,
      nextRunAt: null,
      lastRunId: null,
      activeVersion: 1,
      demo: true,
      createdAt: iso(),
      updatedAt: iso(),
    };
    a.nextRunAt = nextRunFor(a);
    S().automations.push(a);
    const base =
      S().plans[
        S().automations.find((x) => x.templateId === tpl.id && x.id !== id)?.id ?? "auto-x"
      ];
    S().plans[id] = structuredClone(base ?? S().plans["auto-x"]!) as Plan;
    emit(a, null, "automation.created", `Created “${a.name}”`);
    emit(a, null, "automation.activated", `Activated “${a.name}”`);
    store.commit();
    if (input.runNow) await automations.runNow(id);
    return ok(a);
  },
  async updateSettings(id, input) {
    const a = S().automations.find((x) => x.id === id);
    if (!a) return fail("not_found", "Automation not found.");
    const topics = [
      ...new Set(input.topics.map((t) => t.trim()).filter((t) => t.length >= 2 && t.length <= 40)),
    ];
    if (topics.length < 1 || topics.length > 8)
      return fail("invalid", "Give 1 to 8 topics, each 2 to 40 characters.");
    const feeds = [...new Set(input.feeds.map((f) => f.trim()).filter(Boolean))];
    if (feeds.length > 8) return fail("invalid", "Use up to 8 feeds.");
    if (feeds.some((f) => !/^https:\/\/\S{4,250}$/.test(f)))
      return fail("invalid", "Every feed must be a full https:// address.");
    const plan = S().plans[id] as Plan;
    const step = plan.steps.find((s) => s.type === "research.web" && s.config?.mode !== "links");
    if (!step) return fail("invalid", "This automation has nothing to research.");
    step.config = { ...(step.config ?? {}), topics, ...(feeds.length ? { feeds } : {}) };
    if (!feeds.length) delete step.config.feeds;
    plan.version += 1;
    a.activeVersion = plan.version;
    a.updatedAt = iso();
    emit(
      a,
      null,
      "automation.updated",
      `Changed what “${a.name}” researches (version ${plan.version})`,
    );
    store.commit();
    return ok(a);
  },
  async pause(id, policy = "finish") {
    const a = S().automations.find((x) => x.id === id);
    if (!a) return fail("not_found", "Automation not found.");
    if (a.status !== "ACTIVE") return fail("invalid", "Only active automations can be paused.");
    tick();
    a.status = "PAUSED";
    a.nextRunAt = null;
    a.updatedAt = iso();
    emit(a, null, "automation.paused", `Paused “${a.name}”`, { currentRun: policy });
    if (policy === "cancel") {
      for (const r of S().runs.filter(
        (x) =>
          x.automationId === id && ["QUEUED", "RUNNING", "WAITING_APPROVAL"].includes(x.status),
      )) {
        await runs.cancel(r.id);
      }
    }
    store.commit();
    return ok(a);
  },
  async resume(id) {
    const a = S().automations.find((x) => x.id === id);
    if (!a) return fail("not_found", "Automation not found.");
    if (a.status !== "PAUSED") return fail("invalid", "Only paused automations can be resumed.");
    tick();
    a.status = "ACTIVE";
    a.updatedAt = iso();
    a.nextRunAt = nextRunFor(a);
    emit(a, null, "automation.resumed", `Resumed “${a.name}”. Missed runs are not replayed.`);
    store.commit();
    return ok(a);
  },
  async archive(id) {
    const a = S().automations.find((x) => x.id === id);
    if (!a) return fail("not_found", "Automation not found.");
    if (a.status === "ARCHIVED") return fail("invalid", "Already archived.");
    tick();
    a.status = "ARCHIVED";
    a.nextRunAt = null;
    a.updatedAt = iso();
    emit(a, null, "automation.archived", `Archived “${a.name}”. History is kept.`);
    store.commit();
    return ok(a);
  },
  async runNow(id) {
    const a = S().automations.find((x) => x.id === id);
    if (!a) return fail("not_found", "Automation not found.");
    if (a.status === "ARCHIVED" || a.status === "DRAFT")
      return fail("invalid", "Activate the automation before running it.");
    tick();
    const plan = S().plans[id] as Plan;
    const runId = store.id("run");
    const active = S().runs.some(
      (r) => r.automationId === id && ["QUEUED", "RUNNING", "WAITING_APPROVAL"].includes(r.status),
    );
    const hasApproval = plan.steps.some((s) => s.type === "approval.request");
    const lim = S().settings.monthlyLimitUsd ?? null;
    const capped = lim !== null && monthSpent() >= lim;
    const run: Run = {
      id: runId,
      automationId: id,
      automationName: a.name,
      version: a.activeVersion ?? 1,
      triggeredBy: "MANUAL",
      status: "QUEUED",
      startedAt: null,
      completedAt: null,
      durationMs: null,
      summary: "Queued to start.",
      error: null,
      tokens: 0,
      costUsd: 0,
      demo: true,
      createdAt: iso(),
    };
    S().runs.push(run);
    a.lastRunId = runId;
    emit(a, runId, "run.queued", "Run queued");
    if (capped || active) {
      finishRun(
        run,
        "CANCELLED",
        capped
          ? "Cancelled: the monthly spending limit is reached. Raise it in Settings to run again."
          : "Cancelled: another run of this automation is already active.",
      );
      emit(a, runId, "run.cancelled", run.summary);
      store.commit();
      return ok(run);
    }
    run.status = hasApproval ? "WAITING_APPROVAL" : "RUNNING";
    run.startedAt = iso();
    run.summary = hasApproval ? "Draft ready. Waiting for your approval." : "Running.";
    emit(a, runId, "run.started", "Run started");
    plan.steps.forEach((s, i) => {
      const beforeApproval =
        !hasApproval || i < plan.steps.findIndex((p) => p.type === "approval.request");
      const isApproval = s.type === "approval.request";
      S().steps.push({
        id: store.id("step"),
        runId,
        stepKey: s.key,
        attempt: 1,
        name: s.key.charAt(0).toUpperCase() + s.key.slice(1),
        type: s.type,
        status: beforeApproval ? "COMPLETED" : isApproval ? "RUNNING" : "PENDING",
        input: beforeApproval || isApproval ? { step: s.key } : null,
        output: beforeApproval ? { ok: true, demo: true } : null,
        error: null,
        startedAt: beforeApproval || isApproval ? iso() : null,
        completedAt: beforeApproval ? iso() : null,
      });
      if (beforeApproval)
        emit(a, runId, "step.completed", `${s.key} completed`, { stepKey: s.key });
    });
    if (hasApproval) {
      const draftId = store.id("draft");
      const text =
        "Demo draft: automations you can't inspect are automations you can't trust. Every run should show what it did, when and why.";
      S().drafts.push({
        id: draftId,
        runId,
        automationId: id,
        revision: 1,
        originalText: text,
        text,
        status: "PENDING_APPROVAL",
        containsLink: false,
        postUrl: null,
        sources: [
          {
            title: "Demo source: observable automation",
            url: "https://example.com/demo/observable",
            date: "2026-12-17",
            score: 0.8,
          },
        ],
      });
      const approvalId = store.id("appr");
      S().approvals.push({
        id: approvalId,
        runId,
        automationId: id,
        automationName: a.name,
        draftId,
        stepKey: "approve",
        status: "PENDING",
        action: "Publish a post to X",
        targetAccount: "@demo_account",
        expiresAt: new Date(
          now().getTime() + S().settings.defaultApprovalExpiryHours * 3_600_000,
        ).toISOString(),
        reviewedAt: null,
        note: null,
        approvedText: null,
        createdAt: iso(),
        demo: true,
      });
      emit(a, runId, "approval.requested", "Approval requested for an X post", { approvalId });
    } else {
      finishRun(run, "COMPLETED", "Completed (demo run).");
      for (const s of S().steps.filter((x) => x.runId === runId)) {
        s.status = "COMPLETED";
        s.completedAt = iso();
        s.startedAt = s.startedAt ?? iso();
        s.output = { ok: true, demo: true };
      }
      emit(a, runId, "run.completed", run.summary);
    }
    store.commit();
    return ok(run);
  },
};

const runs: Repositories["runs"] = {
  async list(filter) {
    settleExpired();
    return S()
      .runs.filter((r) => (filter?.automationId ? r.automationId === filter.automationId : true))
      .filter((r) => (filter?.status ? r.status === filter.status : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  async get(id) {
    settleExpired();
    const run = S().runs.find((r) => r.id === id);
    if (!run) return null;
    const steps = S().steps.filter((s) => s.runId === id);
    return { run, steps, explanation: S().explanations[id] ?? null };
  },
  async cancel(id) {
    const run = S().runs.find((r) => r.id === id);
    if (!run) return fail("not_found", "Run not found.");
    if (!["QUEUED", "RUNNING", "WAITING_APPROVAL"].includes(run.status))
      return fail("invalid", "This run has already finished.");
    tick();
    finishRun(run, "CANCELLED", "Cancelled by you.");
    for (const s of S().steps.filter(
      (x) => x.runId === id && (x.status === "RUNNING" || x.status === "PENDING"),
    )) {
      s.status = "SKIPPED";
    }
    for (const ap of S().approvals.filter((x) => x.runId === id && x.status === "PENDING")) {
      ap.status = "REJECTED";
      ap.reviewedAt = iso();
      ap.note = "Run cancelled.";
      const d = S().drafts.find((x) => x.id === ap.draftId);
      if (d) d.status = "REJECTED";
    }
    emit(autoName(run.automationId), id, "run.cancelled", "Run cancelled by you");
    store.commit();
    return ok(run);
  },
  async retry(id) {
    const run = S().runs.find((r) => r.id === id);
    if (!run) return fail("not_found", "Run not found.");
    if (run.status !== "FAILED") return fail("invalid", "Only failed runs can be retried.");
    const x = S().integrations.find((i) => i.provider === "x");
    const failed = S().steps.find((s) => s.runId === id && s.status === "FAILED");
    if (!failed) return fail("invalid", "No failed step to retry.");
    tick();
    const a = autoName(run.automationId);
    const attempt =
      Math.max(
        ...S()
          .steps.filter((s) => s.runId === id && s.stepKey === failed.stepKey)
          .map((s) => s.attempt),
      ) + 1;
    const stillBroken = failed.error?.code === "X_AUTH_EXPIRED" && x?.status !== "CONNECTED";
    const next = {
      id: store.id("step"),
      runId: id,
      stepKey: failed.stepKey,
      attempt,
      name: failed.name,
      type: failed.type,
      status: stillBroken ? ("FAILED" as const) : ("COMPLETED" as const),
      input: failed.input,
      output: stillBroken
        ? null
        : { postUrl: "https://x.example/demo/status/0000000000000002", demo: true },
      error: stillBroken ? failed.error : null,
      startedAt: iso(),
      completedAt: iso(),
    };
    S().steps.push(next);
    emit(
      a,
      id,
      "step.started",
      `${failed.name} retried (attempt ${attempt}). Earlier work was reused.`,
      { stepKey: failed.stepKey, attempt },
    );
    if (stillBroken) {
      emit(
        a,
        id,
        "step.failed",
        `${failed.name} failed again: the X connection is still expired.`,
        { stepKey: failed.stepKey, attempt },
      );
      store.commit();
      return fail(
        "still_failing",
        "The X connection is still expired. Reconnect X on the Integrations page, then retry.",
      );
    }
    run.status = "COMPLETED";
    run.error = null;
    run.summary = "Published after retry.";
    run.completedAt = iso();
    const draft = S().drafts.find((d) => d.runId === id);
    if (draft) {
      draft.status = "PUBLISHED";
      draft.postUrl = "https://x.example/demo/status/0000000000000002";
    }
    emit(a, id, "step.completed", `${failed.name} completed on attempt ${attempt}`, {
      stepKey: failed.stepKey,
      attempt,
    });
    emit(a, id, "run.completed", run.summary);
    store.commit();
    return ok(run);
  },
  async resolvePublish() {
    return fail("invalid", "There is no unclear post to settle in the demo.");
  },
  async explain(id) {
    const e = S().explanations[id];
    if (!e) return fail("not_found", "There is nothing to explain for this run.");
    return ok(e);
  },
};

const events: Repositories["events"] = {
  async list(filter?: EventFilter) {
    settleExpired();
    return S()
      .events.filter((e) => (filter?.automationId ? e.automationId === filter.automationId : true))
      .filter((e) => (filter?.category ? eventCategory(e.type) === filter.category : true))
      .filter((e) => {
        if (!filter?.status) return true;
        const bad =
          e.type.endsWith(".failed") ||
          e.type === "approval.rejected" ||
          e.type === "approval.expired";
        return filter.status === "failed" ? bad : !bad;
      })
      .filter((e) => (filter?.from ? e.occurredAt.slice(0, 10) >= filter.from : true))
      .filter((e) => (filter?.to ? e.occurredAt.slice(0, 10) <= filter.to : true))
      .sort((a, b) => Number(b.position) - Number(a.position));
  },
};

const afail = (
  error: ApprovalDecisionError,
  message: string,
): Result<never, ApprovalDecisionError> => fail(error, message);

function refuse(a: Approval): Result<never, ApprovalDecisionError> | null {
  if (a.status === "EXPIRED")
    return afail("expired", "This approval has expired. Nothing was published.");
  if (a.status !== "PENDING") return afail("settled", "This approval has already been decided.");
  return null;
}

const COMPOSE_TEMPLATE = "tpl-compose";

const posts: Repositories["posts"] = {
  async compose(input) {
    const problems = validateDraft(input.text);
    if (problems.length) return fail("invalid", problems[0]!.message);
    const at = input.publishAt ? new Date(input.publishAt).getTime() : null;
    if (at !== null && (at < now().getTime() - 60_000 || at > now().getTime() + 7 * D))
      return fail("invalid", "Pick a time from now to 7 days ahead.");
    const later = at !== null && at > now().getTime() + 60_000;
    tick();
    let a = S().automations.find((x) => x.templateId === COMPOSE_TEMPLATE);
    if (!a) {
      a = {
        id: store.id("auto"),
        name: "Posts I write",
        description: "Posts you wrote yourself.",
        status: "ACTIVE",
        triggerType: "MANUAL",
        schedule: null,
        templateId: COMPOSE_TEMPLATE,
        nextRunAt: null,
        lastRunId: null,
        activeVersion: 1,
        demo: true,
        createdAt: iso(),
        updatedAt: iso(),
      };
      S().automations.push(a);
    }
    const text = input.text.trim();
    const runId = store.id("run");
    const run: Run = {
      id: runId,
      automationId: a.id,
      automationName: a.name,
      version: 1,
      triggeredBy: "MANUAL",
      status: later ? "RUNNING" : "COMPLETED",
      startedAt: iso(),
      completedAt: later ? null : iso(),
      durationMs: later ? null : 0,
      summary: later
        ? `Written by you. Scheduled to post at ${formatDateTime(input.publishAt!)} (demo: nothing is really posted).`
        : "Written by you. Posted (demo: nothing is really posted).",
      error: null,
      tokens: 0,
      costUsd: later ? 0 : xPostCostUsd(text),
      demo: true,
      createdAt: iso(),
    };
    S().runs.push(run);
    a.lastRunId = runId;
    const draftId = store.id("draft");
    const postUrl = "https://x.example/demo/status/0000000000000009";
    S().drafts.push({
      id: draftId,
      runId,
      automationId: a.id,
      revision: 1,
      originalText: text,
      text,
      status: later ? "APPROVED" : "PUBLISHED",
      containsLink: /https?:\/\/\S+/.test(text),
      postUrl: later ? null : postUrl,
      sources: [],
    });
    const approvalId = store.id("appr");
    S().approvals.push({
      id: approvalId,
      runId,
      automationId: a.id,
      automationName: a.name,
      draftId,
      stepKey: "approve",
      status: "APPROVED",
      action: "Publish a post to X",
      targetAccount: "@demo_account",
      expiresAt: new Date(now().getTime() + 7 * D).toISOString(),
      reviewedAt: iso(),
      note: null,
      approvedText: text,
      draftedBy: "written by you",
      publishAfter: later ? input.publishAt! : null,
      createdAt: iso(),
      demo: true,
    });
    for (const [key, type] of [
      ["approve", "approval.request"],
      ["publish", "x.publish"],
    ] as const) {
      const done = key === "approve" || !later;
      S().steps.push({
        id: store.id("step"),
        runId,
        stepKey: key,
        attempt: 1,
        name: key === "approve" ? "Approval" : "Publish",
        type,
        status: done ? "COMPLETED" : "PENDING",
        input: null,
        output: done ? (key === "publish" ? { postUrl, demo: true } : { ok: true }) : null,
        error: null,
        startedAt: done ? iso() : null,
        completedAt: done ? iso() : null,
      });
    }
    emit(
      a,
      runId,
      "approval.approved",
      later ? "You wrote an X post, to be posted later" : "You wrote an X post",
      {
        approvalId,
      },
    );
    store.commit();
    return ok({ runId });
  },

  async reschedule(approvalId, publishAt) {
    const ap = S().approvals.find((x) => x.id === approvalId);
    if (!ap) return fail("not_found", "Post not found.");
    const run = S().runs.find((r) => r.id === ap.runId);
    if (ap.status !== "APPROVED" || !run || !["QUEUED", "RUNNING"].includes(run.status))
      return fail("invalid", "This post is no longer waiting. It cannot be moved.");
    const t = new Date(publishAt).getTime();
    if (t < now().getTime() - 60_000 || t > now().getTime() + 7 * D)
      return fail("invalid", "Pick a time from now to 7 days ahead.");
    tick();
    ap.publishAfter = publishAt;
    run.summary = `Scheduled to post at ${formatDateTime(publishAt)} (demo: nothing is really posted).`;
    store.commit();
    return ok(true as const);
  },
};

const approvals: Repositories["approvals"] = {
  async list() {
    settleExpired();
    const rank = (a: Approval) => (a.status === "PENDING" ? 0 : 1);
    return [...S().approvals].sort((a, b) =>
      rank(a) !== rank(b)
        ? rank(a) - rank(b)
        : a.status === "PENDING"
          ? a.expiresAt.localeCompare(b.expiresAt)
          : b.createdAt.localeCompare(a.createdAt),
    );
  },
  async get(id) {
    settleExpired();
    const approval = S().approvals.find((a) => a.id === id);
    if (!approval) return null;
    const draft = S().drafts.find((d) => d.id === approval.draftId)!;
    return { approval, draft };
  },
  async editDraft(draftId, text) {
    settleExpired();
    const d = S().drafts.find((x) => x.id === draftId);
    if (!d) return afail("not_found", "Draft not found.");
    if (d.status !== "PENDING_APPROVAL")
      return afail("settled", "This draft can no longer be edited.");
    if (text === d.text) return ok(d);
    tick();
    d.text = text;
    d.revision += 1;
    d.containsLink = containsLink(text);
    emit(
      autoName(d.automationId),
      d.runId,
      "draft.edited",
      `Draft edited (revision ${d.revision})`,
      { draftId },
    );
    store.commit();
    return ok(d);
  },
  async approve(id, input) {
    settleExpired();
    const a = S().approvals.find((x) => x.id === id);
    if (!a) return afail("not_found", "Approval not found.");
    const refused = refuse(a);
    if (refused) {
      store.commit();
      return refused;
    }
    const d = S().drafts.find((x) => x.id === a.draftId)!;
    if (input.revision !== d.revision) {
      return {
        ok: false as const,
        error: "stale" as const,
        message: "The draft changed since you opened it.",
        latest: d,
      };
    }
    const problems = validateDraft(input.text);
    if (problems.length) return afail("invalid", problems[0]!.message);
    tick();
    d.text = input.text;
    const later = input.publishAt && new Date(input.publishAt).getTime() > now().getTime() + 60_000;
    if (later) {
      d.status = "APPROVED";
      a.status = "APPROVED";
      a.reviewedAt = iso();
      a.approvedText = input.text;
      a.publishAfter = input.publishAt;
      const run = S().runs.find((r) => r.id === a.runId)!;
      run.status = "RUNNING";
      run.summary = `Approved. Scheduled to post at ${formatDateTime(input.publishAt!)} (demo: nothing is really posted).`;
      emit(
        autoName(a.automationId),
        run.id,
        "approval.approved",
        "Approved an X post, to be posted later",
        { approvalId: id },
      );
      store.commit();
      return ok(a);
    }
    d.status = "PUBLISHED";
    d.postUrl = "https://x.example/demo/status/0000000000000003";
    a.status = "APPROVED";
    a.reviewedAt = iso();
    a.approvedText = input.text;
    const run = S().runs.find((r) => r.id === a.runId)!;
    for (const s of S().steps.filter((x) => x.runId === run.id)) {
      if (s.status === "RUNNING" || s.status === "PENDING") {
        s.status = "COMPLETED";
        s.startedAt = s.startedAt ?? iso();
        s.completedAt = iso();
        s.output =
          s.stepKey === "publish"
            ? { postUrl: d.postUrl, demo: true, costUsd: xPostCostUsd(input.text) }
            : { ok: true };
      }
    }
    run.costUsd = Number((run.costUsd + xPostCostUsd(input.text)).toFixed(3));
    finishRun(run, "COMPLETED", "Published after approval (demo: nothing was really posted).");
    const au = autoName(a.automationId);
    emit(au, run.id, "approval.approved", "Approved an X post", { approvalId: id });
    emit(au, run.id, "run.completed", run.summary);
    store.commit();
    return ok(a);
  },
  async reject(id, reason) {
    settleExpired();
    const a = S().approvals.find((x) => x.id === id);
    if (!a) return afail("not_found", "Approval not found.");
    const refused = refuse(a);
    if (refused) {
      store.commit();
      return refused;
    }
    tick();
    a.status = "REJECTED";
    a.reviewedAt = iso();
    a.note = reason?.trim() || null;
    const d = S().drafts.find((x) => x.id === a.draftId);
    if (d) d.status = "REJECTED";
    const run = S().runs.find((r) => r.id === a.runId)!;
    for (const s of S().steps.filter((x) => x.runId === run.id)) {
      if (s.status === "RUNNING") {
        s.status = "COMPLETED";
        s.completedAt = iso();
      } else if (s.status === "PENDING") s.status = "SKIPPED";
    }
    finishRun(run, "CANCELLED", `Draft rejected${a.note ? `: ${a.note}` : "."}`);
    const au = autoName(a.automationId);
    emit(au, run.id, "approval.rejected", `Rejected an X post${a.note ? `: ${a.note}` : ""}`, {
      approvalId: id,
    });
    emit(au, run.id, "run.cancelled", run.summary);
    store.commit();
    return ok(a);
  },
};

const integrations: Repositories["integrations"] = {
  async list() {
    return S().integrations;
  },
  async connect(provider) {
    const i = S().integrations.find((x) => x.provider === provider);
    if (!i) return fail("not_found", "Unknown integration.");
    if (!i.available) return fail("unavailable", `${i.name} is planned for a later release.`);
    tick();
    i.status = "CONNECTED";
    i.accountLabel = "@demo_account";
    i.scopes = X_SCOPES_LIST;
    i.lastError = null;
    i.connectedAt = iso();
    store.commit();
    return ok(i);
  },
  async disconnect(provider) {
    const i = S().integrations.find((x) => x.provider === provider);
    if (!i) return fail("not_found", "Unknown integration.");
    tick();
    i.status = "DISCONNECTED";
    i.lastError = null;
    store.commit();
    return ok(i);
  },
};

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

/** Demo spend this month: AI cost of runs plus the X cost of posts that went out. */
function monthSpent(): number {
  const n = now();
  const same = (iso: string) => {
    const d = new Date(iso);
    return d.getUTCFullYear() === n.getUTCFullYear() && d.getUTCMonth() === n.getUTCMonth();
  };
  return S()
    .runs.filter((r) => same(r.createdAt))
    .reduce((sum, r) => {
      const d = S().drafts.find((x) => x.runId === r.id && x.status === "PUBLISHED");
      return sum + r.costUsd + (d ? xPostCostUsd(d.text) : 0);
    }, 0);
}

const analytics: Repositories["analytics"] = {
  async posts() {
    return [];
  },
  async spend() {
    const spentUsd = Number(monthSpent().toFixed(3));
    const limitUsd = S().settings.monthlyLimitUsd ?? null;
    const n = now();
    return {
      monthStart: new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 1)).toISOString(),
      spentUsd,
      limitUsd,
      state: spendState(spentUsd, limitUsd),
    };
  },
  async get(days: AnalyticsPeriod): Promise<AnalyticsData> {
    settleExpired();
    const since = now().getTime() - days * D;
    const rs = S().runs.filter((r) => new Date(r.createdAt).getTime() >= since);
    const finished = rs.filter((r) => ["COMPLETED", "FAILED"].includes(r.status));
    const rate = (xs: Run[]) => {
      const f = xs.filter((r) => ["COMPLETED", "FAILED"].includes(r.status));
      return f.length ? f.filter((r) => r.status === "COMPLETED").length / f.length : 1;
    };
    const publishCost = (r: Run) => {
      const d = S().drafts.find((x) => x.runId === r.id && x.status === "PUBLISHED");
      return d ? xPostCostUsd(d.text) : 0;
    };
    const daily: AnalyticsData["daily"] = [];
    for (let i = days - 1; i >= 0; i--) {
      const day = new Date(now().getTime() - i * D).toISOString().slice(0, 10);
      const dr = rs.filter((r) => r.createdAt.slice(0, 10) === day);
      daily.push({
        date: day,
        runs: dr.length,
        failed: dr.filter((r) => r.status === "FAILED").length,
      });
    }
    const ids = [...new Set(rs.map((r) => r.automationId))];
    return {
      days,
      runs: rs.length,
      successRate: rate(rs),
      medianDurationMs: median(finished.map((r) => r.durationMs ?? 0)),
      tokens: rs.reduce((n, r) => n + r.tokens, 0),
      aiCostUsd: Number(rs.reduce((n, r) => n + r.costUsd, 0).toFixed(3)),
      xApiCostUsd: Number(rs.reduce((n, r) => n + publishCost(r), 0).toFixed(3)),
      daily,
      perAutomation: ids.map((id) => {
        const xs = rs.filter((r) => r.automationId === id);
        return {
          automationId: id,
          name: xs[0]!.automationName,
          runs: xs.length,
          successRate: rate(xs),
          medianDurationMs: median(
            xs.filter((r) => r.durationMs != null).map((r) => r.durationMs!),
          ),
          tokens: xs.reduce((n, r) => n + r.tokens, 0),
          aiCostUsd: Number(xs.reduce((n, r) => n + r.costUsd, 0).toFixed(3)),
          xApiCostUsd: Number(xs.reduce((n, r) => n + publishCost(r), 0).toFixed(3)),
        };
      }),
    };
  },
  async dashboard(): Promise<DashboardData> {
    settleExpired();
    const dayStart = new Date(now());
    dayStart.setUTCHours(0, 0, 0, 0);
    const today = S().runs.filter(
      (r) => new Date(r.createdAt).getTime() >= dayStart.getTime() - 5.5 * 3_600_000,
    );
    const done = today.filter((r) => ["COMPLETED", "FAILED"].includes(r.status));
    const week = S().runs.filter(
      (r) =>
        ["COMPLETED", "FAILED"].includes(r.status) &&
        new Date(r.createdAt).getTime() >= now().getTime() - 7 * D,
    );
    const rate = done.length ? done : week;
    const pending = S()
      .approvals.filter((a) => a.status === "PENDING")
      .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
    return {
      activeAutomations: S().automations.filter((a) => a.status === "ACTIVE").length,
      runsToday: today.length,
      successRate: rate.length
        ? rate.filter((r) => r.status === "COMPLETED").length / rate.length
        : 1,
      pendingApprovals: pending.length,
      recentEvents: [...S().events]
        .sort((a, b) => Number(b.position) - Number(a.position))
        .slice(0, 8),
      activeList: S().automations.filter((a) => a.status === "ACTIVE"),
      pending,
    };
  },
};

const settings: Repositories["settings"] = {
  async get() {
    return { ...S().settings, monthlyLimitUsd: S().settings.monthlyLimitUsd ?? null };
  },
  async update(patch) {
    const next = { ...S().settings, ...patch };
    if (!next.name.trim()) return fail("invalid", "Name can't be empty.");
    if (
      next.monthlyLimitUsd != null &&
      !(next.monthlyLimitUsd >= 0 && next.monthlyLimitUsd <= 100000)
    )
      return fail("invalid", "The limit must be between $0 and $100,000, or empty for no limit.");
    S().settings = next;
    store.commit();
    return ok(next);
  },
  async resetDemo() {
    store.reset();
  },
};

/**
 * Like a real API, every read returns a copy. Screens never hold live store
 * objects, so "the revision I saw" cannot change underneath them.
 */
function detached<T extends object>(repo: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, fn] of Object.entries(repo)) {
    out[key] = async (...args: unknown[]) =>
      structuredClone(await (fn as (...a: unknown[]) => Promise<unknown>)(...args));
  }
  return out as T;
}

export const repositories: Repositories = {
  capabilities: {
    runNow: true,
    retry: true,
    explainFailures: true,
    connectIntegrations: true,
    unavailableNote: "",
  },
  automations: detached(automations),
  runs: detached(runs),
  events: detached(events),
  approvals: detached(approvals),
  posts: detached(posts),
  integrations: detached(integrations),
  analytics: detached(analytics),
  settings: detached(settings),
  sources: detached({
    async list() {
      return [] as SourcePreference[];
    },
    async set() {
      return fail("unavailable", "Source lists need a real account.");
    },
  }),
  ai: detached({
    async status() {
      return { connected: false, last4: null };
    },
    async saveKey() {
      return fail("unavailable", "Claude drafting needs a real account.");
    },
    async removeKey() {
      return ok(true as const);
    },
    async test() {
      return fail("unavailable", "Claude drafting needs a real account.");
    },
  }),
  chat: detached({
    async status() {
      return { linked: false, linkedAt: null };
    },
    async start() {
      return fail("unavailable", "Telegram needs a real account.");
    },
    async unlink() {
      return ok(true as const);
    },
  }),
  push: detached({
    async publicKey() {
      return null;
    },
    async save() {
      return fail("unavailable", "Notifications need a real account.");
    },
    async remove() {
      return ok(true as const);
    },
    async sendTest() {
      return fail("unavailable", "Notifications need a real account.");
    },
  }),
};
export type { ContentDraft };
void ago;
void M;
