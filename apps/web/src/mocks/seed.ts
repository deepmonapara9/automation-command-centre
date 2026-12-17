import type {
  Approval,
  Automation,
  AutomationEvent,
  AutomationTemplate,
  ContentDraft,
  ExecutionStep,
  FailureExplanation,
  Integration,
  Plan,
  Run,
  UserSettings,
} from "@acc/contracts";
import { ago, ahead, D, H, M } from "./clock";

export type Seed = {
  settings: UserSettings;
  automations: Automation[];
  plans: Record<string, Plan>;
  runs: Run[];
  steps: ExecutionStep[];
  explanations: Record<string, FailureExplanation>;
  approvals: Approval[];
  drafts: ContentDraft[];
  integrations: Integration[];
  events: AutomationEvent[];
  templates: AutomationTemplate[];
};

const TZ = "Asia/Kolkata";
const USER = "demo-user";

const X_SCOPES = [
  { scope: "tweet.read", allows: "Read posts, to check recent posts and avoid repeats" },
  { scope: "tweet.write", allows: "Publish a post, only after you approve it" },
  { scope: "users.read", allows: "Show the connected account name" },
  { scope: "offline.access", allows: "Stay connected without signing in again" },
];

export const TEMPLATES: AutomationTemplate[] = [
  {
    id: "tpl-x-publisher",
    name: "Daily AI Research and X Publisher",
    description:
      "Every weekday, research AI and developer news, draft one original X post in your style and send it for approval.",
    defaultSchedule: { cron: "0 9 * * 1-5", timezone: TZ, label: "Weekdays at 9:00 AM" },
    triggerType: "SCHEDULE",
    steps: ["Research", "Assess sources", "Draft", "Validate", "Approval", "Publish"],
    integrations: ["X"],
    approvalPoints: ["Publishing a post to X"],
  },
  {
    id: "tpl-weekly-digest",
    name: "Weekly Research Digest",
    description: "Collect the week's best sources into one summary. Nothing is published.",
    defaultSchedule: { cron: "0 17 * * 5", timezone: TZ, label: "Fridays at 5:00 PM" },
    triggerType: "SCHEDULE",
    steps: ["Research", "Assess sources", "Summarise"],
    integrations: [],
    approvalPoints: [],
  },
  {
    id: "tpl-link-check",
    name: "Link Health Check",
    description: "Check that a list of public links still responds. Runs on demand.",
    defaultSchedule: null,
    triggerType: "MANUAL",
    steps: ["Fetch links", "Report"],
    integrations: [],
    approvalPoints: [],
  },
];

const publisherPlan = (cron: string): Plan => ({
  version: 1,
  trigger: { type: "SCHEDULE", cron, timezone: TZ },
  steps: [
    { key: "research", type: "research.web", config: { topics: ["AI", "developer tools"] } },
    { key: "assess", type: "sources.assess", needs: ["research"] },
    { key: "draft", type: "content.generate", needs: ["assess"], config: { platform: "x" } },
    { key: "validate", type: "content.validate", needs: ["draft"] },
    {
      key: "approve",
      type: "approval.request",
      needs: ["validate"],
      config: { expiresInHours: 24 },
    },
    { key: "publish", type: "x.publish", needs: ["approve"] },
  ],
});

const digestPlan: Plan = {
  version: 1,
  trigger: { type: "SCHEDULE", cron: "0 17 * * 5", timezone: TZ },
  steps: [
    { key: "research", type: "research.web", config: { topics: ["AI"] } },
    { key: "assess", type: "sources.assess", needs: ["research"] },
    {
      key: "summarise",
      type: "content.generate",
      needs: ["assess"],
      config: { platform: "digest" },
    },
  ],
};

const linkPlan: Plan = {
  version: 1,
  trigger: { type: "MANUAL" },
  steps: [
    { key: "fetch", type: "research.web", config: { mode: "links" } },
    { key: "report", type: "content.generate", needs: ["fetch"], config: { platform: "report" } },
  ],
};

const auto = (
  a: Partial<Automation> & Pick<Automation, "id" | "name" | "description">,
): Automation => ({
  status: "ACTIVE",
  triggerType: "SCHEDULE",
  schedule: { cron: "0 9 * * 1-5", timezone: TZ, label: "Weekdays at 9:00 AM" },
  templateId: null,
  nextRunAt: null,
  lastRunId: null,
  activeVersion: 1,
  demo: true,
  createdAt: ago(30 * D),
  updatedAt: ago(1 * D),
  ...a,
});

const automations: Automation[] = [
  auto({
    id: "auto-x",
    name: "Daily AI Research and X Publisher",
    description: "Research AI news each weekday and send one original X post for approval.",
    templateId: "tpl-x-publisher",
    nextRunAt: ahead(1 * D + 0 * H),
    lastRunId: "run-x-5",
  }),
  auto({
    id: "auto-digest",
    name: "Weekly Research Digest",
    description: "Summarise the week's best AI sources. Nothing is published.",
    templateId: "tpl-weekly-digest",
    schedule: { cron: "0 17 * * 5", timezone: TZ, label: "Fridays at 5:00 PM" },
    nextRunAt: ahead(1 * D + 7 * H),
    lastRunId: "run-digest-1",
  }),
  auto({
    id: "auto-links",
    name: "Docs Link Health Check",
    description: "Check that public documentation links still respond.",
    templateId: "tpl-link-check",
    triggerType: "MANUAL",
    schedule: null,
    lastRunId: "run-links-1",
    nextRunAt: null,
  }),
  auto({
    id: "auto-evening",
    name: "Evening Build-in-Public Post",
    description: "Draft a short progress post each evening. Paused while travelling.",
    status: "PAUSED",
    schedule: { cron: "0 20 * * 1-5", timezone: TZ, label: "Weekdays at 8:00 PM" },
    nextRunAt: null,
    lastRunId: "run-evening-1",
    templateId: "tpl-x-publisher",
  }),
  auto({
    id: "auto-github",
    name: "GitHub Release Watcher",
    description: "Not active yet: needs the GitHub integration, planned for a later release.",
    status: "DRAFT",
    triggerType: "SCHEDULE",
    schedule: { cron: "0 10 * * *", timezone: TZ, label: "Daily at 10:00 AM" },
    activeVersion: null,
    nextRunAt: null,
    lastRunId: null,
  }),
  auto({
    id: "auto-old",
    name: "Old RSS Roundup",
    description: "Archived. Its history is kept.",
    status: "ARCHIVED",
    schedule: { cron: "0 8 * * 1", timezone: TZ, label: "Mondays at 8:00 AM" },
    nextRunAt: null,
    lastRunId: null,
    createdAt: ago(90 * D),
  }),
];

const plans: Record<string, Plan> = {
  "auto-x": publisherPlan("0 9 * * 1-5"),
  "auto-digest": digestPlan,
  "auto-links": linkPlan,
  "auto-evening": publisherPlan("0 20 * * 1-5"),
  "auto-github": { ...digestPlan, steps: digestPlan.steps },
  "auto-old": digestPlan,
};

const STEP_NAMES: Record<string, string> = {
  research: "Research",
  assess: "Assess sources",
  draft: "Draft",
  validate: "Validate",
  approve: "Approval",
  publish: "Publish",
};
const STEP_TYPES_BY_KEY: Record<string, string> = {
  research: "research.web",
  assess: "sources.assess",
  draft: "content.generate",
  validate: "content.validate",
  approve: "approval.request",
  publish: "x.publish",
};

let sid = 0;
function mkSteps(
  runId: string,
  startMsAgo: number,
  statuses: Partial<Record<string, ExecutionStep["status"]>>,
  extras: Partial<Record<string, Partial<ExecutionStep>>> = {},
): ExecutionStep[] {
  const keys = ["research", "assess", "draft", "validate", "approve", "publish"];
  return keys.map((key, i) => {
    const status = statuses[key] ?? "PENDING";
    const started = status === "PENDING" ? null : ago(startMsAgo - i * 45_000);
    const done =
      status === "COMPLETED" || status === "FAILED" ? ago(startMsAgo - i * 45_000 - 30_000) : null;
    return {
      id: `step-${++sid}`,
      runId,
      stepKey: key,
      attempt: 1,
      name: STEP_NAMES[key]!,
      type: STEP_TYPES_BY_KEY[key]!,
      status,
      input: status === "PENDING" ? null : { step: key },
      output: status === "COMPLETED" ? { ok: true } : null,
      error: null,
      startedAt: started,
      completedAt: done,
      ...extras[key],
    };
  });
}

const researchOut = {
  sources: 6,
  kept: 3,
  note: "Titles, links and dates saved. Page text was treated as data only.",
};

const runs: Run[] = [];
const steps: ExecutionStep[] = [];
function addRun(r: Run, s: ExecutionStep[]) {
  runs.push(r);
  steps.push(...s);
}
const base = (
  r: Partial<Run> & Pick<Run, "id" | "automationId" | "automationName" | "status" | "summary">,
): Run => ({
  version: 1,
  triggeredBy: "SCHEDULE",
  startedAt: null,
  completedAt: null,
  durationMs: null,
  error: null,
  tokens: 0,
  costUsd: 0,
  demo: true,
  createdAt: ago(0),
  ...r,
});

// Flagship: today's run is waiting for approval.
addRun(
  base({
    id: "run-x-1",
    automationId: "auto-x",
    automationName: "Daily AI Research and X Publisher",
    status: "WAITING_APPROVAL",
    summary: "Draft ready. Waiting for your approval.",
    startedAt: ago(28 * M),
    createdAt: ago(28 * M),
    tokens: 6200,
    costUsd: 0.041,
  }),
  mkSteps(
    "run-x-1",
    28 * M,
    {
      research: "COMPLETED",
      assess: "COMPLETED",
      draft: "COMPLETED",
      validate: "COMPLETED",
      approve: "RUNNING",
    },
    { research: { output: researchOut } },
  ),
);

// Failure with a clear cause: expired X access.
addRun(
  base({
    id: "run-x-2",
    automationId: "auto-x",
    automationName: "Daily AI Research and X Publisher",
    status: "FAILED",
    summary: "Publishing failed: the X connection has expired.",
    startedAt: ago(1 * D + 4 * H),
    completedAt: ago(1 * D + 3 * H),
    durationMs: 1 * H + 4 * M,
    createdAt: ago(1 * D + 4 * H),
    error: {
      stepKey: "publish",
      code: "X_AUTH_EXPIRED",
      message: "X rejected the access token (401).",
    },
    tokens: 5800,
    costUsd: 0.038,
  }),
  mkSteps(
    "run-x-2",
    1 * D + 4 * H,
    {
      research: "COMPLETED",
      assess: "COMPLETED",
      draft: "COMPLETED",
      validate: "COMPLETED",
      approve: "COMPLETED",
      publish: "FAILED",
    },
    {
      publish: {
        input: { approvedTextRevision: 2, account: "@demo_account" },
        error: { code: "X_AUTH_EXPIRED", message: "X rejected the access token (401)." },
      },
    },
  ),
);

// Completed posts
addRun(
  base({
    id: "run-x-3",
    automationId: "auto-x",
    automationName: "Daily AI Research and X Publisher",
    status: "COMPLETED",
    summary: "Published after approval.",
    startedAt: ago(2 * D + 4 * H),
    completedAt: ago(2 * D + 3 * H),
    durationMs: 52 * M,
    createdAt: ago(2 * D + 4 * H),
    tokens: 6000,
    costUsd: 0.039,
  }),
  mkSteps(
    "run-x-3",
    2 * D + 4 * H,
    {
      research: "COMPLETED",
      assess: "COMPLETED",
      draft: "COMPLETED",
      validate: "COMPLETED",
      approve: "COMPLETED",
      publish: "COMPLETED",
    },
    {
      publish: {
        output: { postUrl: "https://x.example/demo/status/0000000000000001", demo: true },
      },
    },
  ),
);
addRun(
  base({
    id: "run-x-4",
    automationId: "auto-x",
    automationName: "Daily AI Research and X Publisher",
    status: "CANCELLED",
    summary: "Cancelled: a run was already waiting for approval.",
    startedAt: null,
    completedAt: ago(3 * D + 4 * H),
    createdAt: ago(3 * D + 4 * H),
    error: null,
  }),
  mkSteps("run-x-4", 3 * D + 4 * H, {}),
);
addRun(
  base({
    id: "run-x-5",
    automationId: "auto-x",
    automationName: "Daily AI Research and X Publisher",
    status: "COMPLETED",
    summary: "Nothing worth posting today. The run ended without a draft.",
    startedAt: ago(4 * D + 4 * H),
    completedAt: ago(4 * D + 4 * H - 2 * M),
    durationMs: 2 * M,
    createdAt: ago(4 * D + 4 * H),
    tokens: 2100,
    costUsd: 0.012,
  }),
  mkSteps("run-x-5", 4 * D + 4 * H, {
    research: "COMPLETED",
    assess: "COMPLETED",
    draft: "SKIPPED",
    validate: "SKIPPED",
    approve: "SKIPPED",
    publish: "SKIPPED",
  }),
);

// Running now: link check
addRun(
  base({
    id: "run-links-2",
    automationId: "auto-links",
    automationName: "Docs Link Health Check",
    status: "RUNNING",
    triggeredBy: "MANUAL",
    summary: "Checking 40 links.",
    startedAt: ago(1 * M),
    createdAt: ago(1 * M),
  }),
  [
    {
      id: `step-${++sid}`,
      runId: "run-links-2",
      stepKey: "fetch",
      attempt: 1,
      name: "Fetch links",
      type: "research.web",
      status: "RUNNING",
      input: { links: 40 },
      output: null,
      error: null,
      startedAt: ago(1 * M),
      completedAt: null,
    },
    {
      id: `step-${++sid}`,
      runId: "run-links-2",
      stepKey: "report",
      attempt: 1,
      name: "Report",
      type: "content.generate",
      status: "PENDING",
      input: null,
      output: null,
      error: null,
      startedAt: null,
      completedAt: null,
    },
  ],
);
// Queued: digest
addRun(
  base({
    id: "run-digest-2",
    automationId: "auto-digest",
    automationName: "Weekly Research Digest",
    status: "QUEUED",
    summary: "Queued to start.",
    createdAt: ago(20_000),
  }),
  [
    {
      id: `step-${++sid}`,
      runId: "run-digest-2",
      stepKey: "research",
      attempt: 1,
      name: "Research",
      type: "research.web",
      status: "PENDING",
      input: null,
      output: null,
      error: null,
      startedAt: null,
      completedAt: null,
    },
    {
      id: `step-${++sid}`,
      runId: "run-digest-2",
      stepKey: "assess",
      attempt: 1,
      name: "Assess sources",
      type: "sources.assess",
      status: "PENDING",
      input: null,
      output: null,
      error: null,
      startedAt: null,
      completedAt: null,
    },
    {
      id: `step-${++sid}`,
      runId: "run-digest-2",
      stepKey: "summarise",
      attempt: 1,
      name: "Summarise",
      type: "content.generate",
      status: "PENDING",
      input: null,
      output: null,
      error: null,
      startedAt: null,
      completedAt: null,
    },
  ],
);
const simple = (
  runId: string,
  keys: [string, string, string][],
  status: ExecutionStep["status"],
  startMsAgo: number,
) =>
  keys.map(([stepKey, name, type], i): ExecutionStep => ({
    id: `step-${++sid}`,
    runId,
    stepKey,
    attempt: 1,
    name,
    type,
    status,
    input: { step: stepKey },
    output: { ok: true },
    error: null,
    startedAt: ago(startMsAgo - i * 30_000),
    completedAt: ago(startMsAgo - i * 30_000 - 20_000),
  }));
addRun(
  base({
    id: "run-digest-1",
    automationId: "auto-digest",
    automationName: "Weekly Research Digest",
    status: "COMPLETED",
    summary: "Digest saved with 8 sources.",
    startedAt: ago(5 * D),
    completedAt: ago(5 * D - 3 * M),
    durationMs: 3 * M,
    createdAt: ago(5 * D),
    tokens: 9400,
    costUsd: 0.061,
  }),
  simple(
    "run-digest-1",
    [
      ["research", "Research", "research.web"],
      ["assess", "Assess sources", "sources.assess"],
      ["summarise", "Summarise", "content.generate"],
    ],
    "COMPLETED",
    5 * D,
  ),
);
addRun(
  base({
    id: "run-links-1",
    automationId: "auto-links",
    automationName: "Docs Link Health Check",
    status: "COMPLETED",
    triggeredBy: "MANUAL",
    summary: "38 of 40 links responded.",
    startedAt: ago(2 * D),
    completedAt: ago(2 * D - 1 * M),
    durationMs: 1 * M,
    createdAt: ago(2 * D),
  }),
  simple(
    "run-links-1",
    [
      ["fetch", "Fetch links", "research.web"],
      ["report", "Report", "content.generate"],
    ],
    "COMPLETED",
    2 * D,
  ),
);
addRun(
  base({
    id: "run-evening-1",
    automationId: "auto-evening",
    automationName: "Evening Build-in-Public Post",
    status: "COMPLETED",
    summary: "Published after approval.",
    startedAt: ago(6 * D),
    completedAt: ago(6 * D - 30 * M),
    durationMs: 30 * M,
    createdAt: ago(6 * D),
    tokens: 4300,
    costUsd: 0.027,
  }),
  mkSteps("run-evening-1", 6 * D, {
    research: "COMPLETED",
    assess: "COMPLETED",
    draft: "COMPLETED",
    validate: "COMPLETED",
    approve: "COMPLETED",
    publish: "COMPLETED",
  }),
);
// A second pending approval (older automation run, expires soon)
addRun(
  base({
    id: "run-evening-2",
    automationId: "auto-evening",
    automationName: "Evening Build-in-Public Post",
    status: "WAITING_APPROVAL",
    summary: "Draft ready. Waiting for your approval.",
    startedAt: ago(21 * H),
    createdAt: ago(21 * H),
    tokens: 4100,
    costUsd: 0.026,
  }),
  mkSteps("run-evening-2", 21 * H, {
    research: "COMPLETED",
    assess: "COMPLETED",
    draft: "COMPLETED",
    validate: "COMPLETED",
    approve: "RUNNING",
  }),
);
// Approved & rejected examples
addRun(
  base({
    id: "run-evening-3",
    automationId: "auto-evening",
    automationName: "Evening Build-in-Public Post",
    status: "CANCELLED",
    summary: "Draft rejected: too promotional.",
    startedAt: ago(7 * D),
    completedAt: ago(7 * D - 20 * M),
    durationMs: 20 * M,
    createdAt: ago(7 * D),
  }),
  mkSteps("run-evening-3", 7 * D, {
    research: "COMPLETED",
    assess: "COMPLETED",
    draft: "COMPLETED",
    validate: "COMPLETED",
    approve: "COMPLETED",
    publish: "SKIPPED",
  }),
);

const explanations: Record<string, FailureExplanation> = {
  "run-x-2": {
    cause:
      "The X connection has expired. X refused the post with an authentication error (401), so nothing was published.",
    evidence: [
      "The publish step failed with X_AUTH_EXPIRED.",
      "Research, assessment, drafting, validation and approval all finished before it.",
      "The X connection shows an error on the Integrations page.",
    ],
    nextStep:
      "Reconnect X on the Integrations page, then retry from the publish step. The approved draft is kept, and research and drafting will not run again.",
    kept: [
      "Approved draft, revision 2",
      "3 sources with titles, links and dates",
      "Approval record",
    ],
  },
};

const drafts: ContentDraft[] = [
  {
    id: "draft-1",
    runId: "run-x-1",
    automationId: "auto-x",
    revision: 1,
    originalText:
      "Small agent loops fail in boring ways: a stale token, a retry that repeats, a log nobody reads. The fix is rarely smarter models. It's visible state and a human in the loop.",
    text: "Small agent loops fail in boring ways: a stale token, a retry that repeats, a log nobody reads. The fix is rarely smarter models. It's visible state and a human in the loop.",
    status: "PENDING_APPROVAL",
    sources: [
      {
        title: "Designing reliable agent workflows (demo source)",
        url: "https://example.com/demo/agent-workflows",
        date: "2026-12-16",
        score: 0.91,
      },
      {
        title: "Idempotency keys in practice (demo source)",
        url: "https://example.com/demo/idempotency",
        date: "2026-12-15",
        score: 0.84,
      },
      {
        title: "Human-in-the-loop patterns (demo source)",
        url: "https://example.com/demo/hitl",
        date: "2026-12-14",
        score: 0.78,
      },
    ],
    containsLink: false,
    postUrl: null,
  },
  {
    id: "draft-2",
    runId: "run-evening-2",
    automationId: "auto-evening",
    revision: 1,
    originalText:
      "Day 41 of building in public: shipped the run inspector today. The hardest part was deciding what NOT to show. Details: https://example.com/demo/inspector",
    text: "Day 41 of building in public: shipped the run inspector today. The hardest part was deciding what NOT to show. Details: https://example.com/demo/inspector",
    status: "PENDING_APPROVAL",
    sources: [
      {
        title: "Changelog, week 6 (demo source)",
        url: "https://example.com/demo/changelog-6",
        date: "2026-12-16",
        score: 0.88,
      },
    ],
    containsLink: true,
    postUrl: null,
  },
  {
    id: "draft-3",
    runId: "run-x-3",
    automationId: "auto-x",
    revision: 2,
    originalText:
      "Observability for AI automations starts with one question: what did it do, and why?",
    text: "Observability for AI automations starts with one question: what did it do, and why? Everything else is a view on that.",
    status: "PUBLISHED",
    sources: [
      {
        title: "Tracing agent runs (demo source)",
        url: "https://example.com/demo/tracing",
        date: "2026-12-14",
        score: 0.86,
      },
    ],
    containsLink: false,
    postUrl: "https://x.example/demo/status/0000000000000001",
  },
  {
    id: "draft-4",
    runId: "run-evening-3",
    automationId: "auto-evening",
    revision: 1,
    originalText: "BIG news!!! Our tool is the best way to automate everything. Act now.",
    text: "BIG news!!! Our tool is the best way to automate everything. Act now.",
    status: "REJECTED",
    sources: [],
    containsLink: false,
    postUrl: null,
  },
  {
    id: "draft-5",
    runId: "run-x-2",
    automationId: "auto-x",
    revision: 2,
    originalText:
      "Retries should reuse earlier work. A failed publish must never trigger new research.",
    text: "Retries should reuse earlier work. A failed publish should never trigger new research or a rewrite.",
    status: "PUBLISH_FAILED",
    sources: [
      {
        title: "Safe retries (demo source)",
        url: "https://example.com/demo/retries",
        date: "2026-12-15",
        score: 0.82,
      },
    ],
    containsLink: false,
    postUrl: null,
  },
];

const approvals: Approval[] = [
  {
    id: "appr-1",
    runId: "run-x-1",
    automationId: "auto-x",
    automationName: "Daily AI Research and X Publisher",
    draftId: "draft-1",
    stepKey: "approve",
    status: "PENDING",
    action: "Publish a post to X",
    targetAccount: "@demo_account",
    expiresAt: ahead(23 * H + 30 * M),
    reviewedAt: null,
    note: null,
    approvedText: null,
    createdAt: ago(28 * M),
    demo: true,
  },
  {
    id: "appr-2",
    runId: "run-evening-2",
    automationId: "auto-evening",
    automationName: "Evening Build-in-Public Post",
    draftId: "draft-2",
    stepKey: "approve",
    status: "PENDING",
    action: "Publish a post to X",
    targetAccount: "@demo_account",
    expiresAt: ahead(3 * H),
    reviewedAt: null,
    note: null,
    approvedText: null,
    createdAt: ago(21 * H),
    demo: true,
  },
  {
    id: "appr-3",
    runId: "run-x-3",
    automationId: "auto-x",
    automationName: "Daily AI Research and X Publisher",
    draftId: "draft-3",
    stepKey: "approve",
    status: "APPROVED",
    action: "Publish a post to X",
    targetAccount: "@demo_account",
    expiresAt: ago(2 * D + 3 * H - 24 * H),
    reviewedAt: ago(2 * D + 3 * H + 30 * M),
    note: null,
    approvedText:
      "Observability for AI automations starts with one question: what did it do, and why? Everything else is a view on that.",
    createdAt: ago(2 * D + 4 * H),
    demo: true,
  },
  {
    id: "appr-4",
    runId: "run-evening-3",
    automationId: "auto-evening",
    automationName: "Evening Build-in-Public Post",
    draftId: "draft-4",
    stepKey: "approve",
    status: "REJECTED",
    action: "Publish a post to X",
    targetAccount: "@demo_account",
    expiresAt: ago(6 * D),
    reviewedAt: ago(7 * D - 15 * M),
    note: "Too promotional for my audience.",
    approvedText: null,
    createdAt: ago(7 * D),
    demo: true,
  },
  {
    id: "appr-5",
    runId: "run-x-2",
    automationId: "auto-x",
    automationName: "Daily AI Research and X Publisher",
    draftId: "draft-5",
    stepKey: "approve",
    status: "APPROVED",
    action: "Publish a post to X",
    targetAccount: "@demo_account",
    expiresAt: ago(1 * D + 4 * H - 24 * H),
    reviewedAt: ago(1 * D + 3 * H + 5 * M),
    note: null,
    approvedText:
      "Retries should reuse earlier work. A failed publish should never trigger new research or a rewrite.",
    createdAt: ago(1 * D + 4 * H),
    demo: true,
  },
];

const integrations: Integration[] = [
  {
    provider: "x",
    name: "X",
    status: "ERROR",
    accountLabel: "@demo_account",
    scopes: X_SCOPES,
    lastError: "Access expired on 16 Dec. Reconnect to publish approved posts.",
    connectedAt: ago(30 * D),
    available: true,
    demo: true,
  },
  {
    provider: "github",
    name: "GitHub",
    status: "DISCONNECTED",
    accountLabel: null,
    scopes: [],
    lastError: null,
    connectedAt: null,
    available: false,
    demo: true,
  },
  {
    provider: "rss",
    name: "RSS",
    status: "DISCONNECTED",
    accountLabel: null,
    scopes: [],
    lastError: null,
    connectedAt: null,
    available: false,
    demo: true,
  },
  {
    provider: "email",
    name: "Email",
    status: "DISCONNECTED",
    accountLabel: null,
    scopes: [],
    lastError: null,
    connectedAt: null,
    available: false,
    demo: true,
  },
  {
    provider: "slack",
    name: "Slack",
    status: "DISCONNECTED",
    accountLabel: null,
    scopes: [],
    lastError: null,
    connectedAt: null,
    available: false,
    demo: true,
  },
];

export const X_SCOPES_LIST = X_SCOPES;

const settings: UserSettings = {
  name: "Demo User",
  email: "demo@example.com",
  timezone: TZ,
  requireApprovalForPublishing: true,
  defaultApprovalExpiryHours: 24,
};

// Events derived from runs, for a coherent timeline.
let eid = 0;
const events: AutomationEvent[] = [];
function ev(
  run: Run | null,
  automationId: string,
  automationName: string,
  type: AutomationEvent["type"],
  at: string,
  message: string,
  seq: number | null,
  payload: Record<string, unknown> = {},
) {
  eid++;
  events.push({
    id: `evt-${eid}`,
    position: String(eid),
    userId: USER,
    automationId,
    automationName,
    runId: run?.id ?? null,
    sequence: seq,
    type,
    occurredAt: at,
    message,
    payload,
  });
}

for (const a of automations) {
  ev(null, a.id, a.name, "automation.created", a.createdAt, `Created “${a.name}”`, null);
  if (a.status === "PAUSED")
    ev(null, a.id, a.name, "automation.paused", ago(8 * D), `Paused “${a.name}”`, null);
  if (a.status === "ARCHIVED")
    ev(null, a.id, a.name, "automation.archived", ago(60 * D), `Archived “${a.name}”`, null);
  if (a.status === "ACTIVE")
    ev(null, a.id, a.name, "automation.activated", ago(29 * D), `Activated “${a.name}”`, null);
}
for (const r of runs) {
  const rs = steps.filter((s) => s.runId === r.id);
  let seq = 1;
  const t0 = r.startedAt ?? r.createdAt;
  ev(r, r.automationId, r.automationName, "run.queued", r.createdAt, "Run queued", seq++);
  if (r.status === "CANCELLED" && !r.startedAt) {
    ev(
      r,
      r.automationId,
      r.automationName,
      "run.cancelled",
      r.completedAt ?? r.createdAt,
      r.summary,
      seq++,
    );
    continue;
  }
  if (r.status === "QUEUED") continue;
  ev(r, r.automationId, r.automationName, "run.started", t0, "Run started", seq++);
  for (const s of rs) {
    if (s.status === "PENDING") continue;
    if (s.status === "SKIPPED") {
      ev(
        r,
        r.automationId,
        r.automationName,
        "step.skipped",
        s.startedAt ?? t0,
        `${s.name} skipped`,
        seq++,
        { stepKey: s.stepKey },
      );
      continue;
    }
    ev(
      r,
      r.automationId,
      r.automationName,
      "step.started",
      s.startedAt ?? t0,
      `${s.name} started`,
      seq++,
      { stepKey: s.stepKey },
    );
    if (s.stepKey === "approve" && s.status === "RUNNING") {
      const ap = approvals.find((a) => a.runId === r.id);
      ev(
        r,
        r.automationId,
        r.automationName,
        "approval.requested",
        s.startedAt ?? t0,
        "Approval requested for an X post",
        seq++,
        { approvalId: ap?.id },
      );
      continue;
    }
    if (s.status === "COMPLETED")
      ev(
        r,
        r.automationId,
        r.automationName,
        "step.completed",
        s.completedAt ?? t0,
        `${s.name} completed`,
        seq++,
        { stepKey: s.stepKey },
      );
    if (s.status === "FAILED")
      ev(
        r,
        r.automationId,
        r.automationName,
        "step.failed",
        s.completedAt ?? t0,
        `${s.name} failed: ${s.error?.message ?? "error"}`,
        seq++,
        { stepKey: s.stepKey, code: s.error?.code },
      );
  }
  if (r.status === "COMPLETED")
    ev(r, r.automationId, r.automationName, "run.completed", r.completedAt ?? t0, r.summary, seq++);
  if (r.status === "FAILED")
    ev(r, r.automationId, r.automationName, "run.failed", r.completedAt ?? t0, r.summary, seq++, {
      code: r.error?.code,
    });
  if (r.status === "CANCELLED")
    ev(r, r.automationId, r.automationName, "run.cancelled", r.completedAt ?? t0, r.summary, seq++);
}
for (const a of approvals) {
  const r = runs.find((x) => x.id === a.runId)!;
  if (a.status === "APPROVED")
    ev(
      r,
      a.automationId,
      a.automationName,
      "approval.approved",
      a.reviewedAt!,
      "Approved an X post",
      90,
      { approvalId: a.id },
    );
  if (a.status === "REJECTED")
    ev(
      r,
      a.automationId,
      a.automationName,
      "approval.rejected",
      a.reviewedAt!,
      `Rejected an X post: ${a.note ?? "no reason given"}`,
      90,
      { approvalId: a.id },
    );
}
ev(
  runs.find((r) => r.id === "run-x-3")!,
  "auto-x",
  "Daily AI Research and X Publisher",
  "draft.edited",
  ago(2 * D + 3 * H + 45 * M),
  "Draft edited before approval (revision 2)",
  91,
  { draftId: "draft-3" },
);

events.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
events.forEach((e, i) => {
  e.position = String(i + 1);
});

export function buildSeed(): Seed {
  return structuredClone({
    settings,
    automations,
    plans,
    runs,
    steps,
    explanations,
    approvals,
    drafts,
    integrations,
    events,
    templates: TEMPLATES,
  });
}
