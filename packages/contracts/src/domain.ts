import { z } from "zod";

export const AutomationStatus = z.enum(["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"]);
export type AutomationStatus = z.infer<typeof AutomationStatus>;

export const TriggerType = z.enum(["MANUAL", "SCHEDULE"]);
export type TriggerType = z.infer<typeof TriggerType>;

export const RunStatus = z.enum([
  "QUEUED",
  "RUNNING",
  "WAITING_APPROVAL",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
]);
export type RunStatus = z.infer<typeof RunStatus>;

export const StepStatus = z.enum(["PENDING", "RUNNING", "COMPLETED", "FAILED", "SKIPPED"]);
export type StepStatus = z.infer<typeof StepStatus>;

export const ApprovalStatus = z.enum(["PENDING", "APPROVED", "REJECTED", "EXPIRED"]);
export type ApprovalStatus = z.infer<typeof ApprovalStatus>;

export const IntegrationStatus = z.enum(["CONNECTED", "DISCONNECTED", "ERROR"]);
export type IntegrationStatus = z.infer<typeof IntegrationStatus>;

export const DraftStatus = z.enum([
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "PUBLISHING",
  "PUBLISHED",
  "PUBLISH_FAILED",
  "PUBLISH_UNKNOWN",
]);
export type DraftStatus = z.infer<typeof DraftStatus>;

/** ISO 8601 timestamp in UTC. */
const Iso = z.string();

export const ScheduleConfig = z.object({
  cron: z.string(),
  timezone: z.string(),
  /** Human description, e.g. "Weekdays at 9:00 AM". */
  label: z.string(),
});
export type ScheduleConfig = z.infer<typeof ScheduleConfig>;

export const Automation = z.object({
  id: z.string(),
  name: z.string().min(1),
  description: z.string(),
  status: AutomationStatus,
  triggerType: TriggerType,
  schedule: ScheduleConfig.nullable(),
  templateId: z.string().nullable(),
  nextRunAt: Iso.nullable(),
  lastRunId: z.string().nullable(),
  activeVersion: z.number().int().nullable(),
  /** Always true in release 1: the data behind it is simulated. */
  demo: z.boolean(),
  createdAt: Iso,
  updatedAt: Iso,
});
export type Automation = z.infer<typeof Automation>;

export const PlanStep = z.object({
  key: z.string(),
  type: z.string(),
  needs: z.array(z.string()).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});
export type PlanStep = z.infer<typeof PlanStep>;

export const Plan = z.object({
  version: z.number().int(),
  trigger: z.object({
    type: TriggerType,
    cron: z.string().optional(),
    timezone: z.string().optional(),
  }),
  steps: z.array(PlanStep).min(1),
});
export type Plan = z.infer<typeof Plan>;

export const Run = z.object({
  id: z.string(),
  automationId: z.string(),
  automationName: z.string(),
  version: z.number().int(),
  triggeredBy: TriggerType,
  status: RunStatus,
  startedAt: Iso.nullable(),
  completedAt: Iso.nullable(),
  durationMs: z.number().nullable(),
  /** Short, human description of the failure or outcome. */
  summary: z.string(),
  error: z.object({ stepKey: z.string(), code: z.string(), message: z.string() }).nullable(),
  tokens: z.number().int(),
  costUsd: z.number(),
  demo: z.boolean(),
  createdAt: Iso,
});
export type Run = z.infer<typeof Run>;

export const ExecutionStep = z.object({
  id: z.string(),
  runId: z.string(),
  stepKey: z.string(),
  attempt: z.number().int(),
  name: z.string(),
  type: z.string(),
  status: StepStatus,
  input: z.record(z.string(), z.unknown()).nullable(),
  output: z.record(z.string(), z.unknown()).nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  startedAt: Iso.nullable(),
  completedAt: Iso.nullable(),
});
export type ExecutionStep = z.infer<typeof ExecutionStep>;

export const FailureExplanation = z.object({
  cause: z.string(),
  evidence: z.array(z.string()),
  nextStep: z.string(),
  kept: z.array(z.string()),
});
export type FailureExplanation = z.infer<typeof FailureExplanation>;

export const RunDetail = z.object({
  run: Run,
  steps: z.array(ExecutionStep),
  explanation: FailureExplanation.nullable(),
});
export type RunDetail = z.infer<typeof RunDetail>;

export const SourceRef = z.object({
  title: z.string(),
  url: z.string(),
  date: z.string(),
  score: z.number().min(0).max(1),
});
export type SourceRef = z.infer<typeof SourceRef>;

export const ContentDraft = z.object({
  id: z.string(),
  runId: z.string(),
  automationId: z.string(),
  /** Increments on every edit; approving sends the revision it saw. */
  revision: z.number().int(),
  originalText: z.string(),
  text: z.string(),
  status: DraftStatus,
  sources: z.array(SourceRef),
  containsLink: z.boolean(),
  postUrl: z.string().nullable(),
  /** Other posts the drafter offered, from the same sources. A person can switch to one. */
  alternatives: z.array(z.object({ label: z.string(), text: z.string() })).optional(),
});
export type ContentDraft = z.infer<typeof ContentDraft>;

export const Approval = z.object({
  id: z.string(),
  runId: z.string(),
  automationId: z.string(),
  automationName: z.string(),
  draftId: z.string(),
  stepKey: z.string(),
  status: ApprovalStatus,
  action: z.string(),
  targetAccount: z.string(),
  expiresAt: Iso,
  reviewedAt: Iso.nullable(),
  note: z.string().nullable(),
  approvedText: z.string().nullable(),
  /** What wrote the draft, for example "template (no AI provider connected)". */
  draftedBy: z.string().optional(),
  /** When an approved post is set to go out, if later than now. */
  publishAfter: Iso.nullable().optional(),
  createdAt: Iso,
  demo: z.boolean(),
});
export type Approval = z.infer<typeof Approval>;

export const ApprovalDetail = z.object({ approval: Approval, draft: ContentDraft });
export type ApprovalDetail = z.infer<typeof ApprovalDetail>;

export const Integration = z.object({
  provider: z.string(),
  name: z.string(),
  status: IntegrationStatus,
  accountLabel: z.string().nullable(),
  scopes: z.array(z.object({ scope: z.string(), allows: z.string() })),
  lastError: z.string().nullable(),
  connectedAt: Iso.nullable(),
  /** Providers that are planned but not yet available. */
  available: z.boolean(),
  /** Why it cannot be connected yet, shown instead of a Connect button. */
  unavailableReason: z.string().optional(),
  demo: z.boolean(),
});
export type Integration = z.infer<typeof Integration>;

export const UserSettings = z.object({
  name: z.string().min(1),
  email: z.string(),
  timezone: z.string(),
  requireApprovalForPublishing: z.boolean(),
  defaultApprovalExpiryHours: z.number().int().min(1).max(168),
  /** Most to spend in a calendar month, in US dollars. null means no limit. */
  monthlyLimitUsd: z.number().min(0).max(100000).nullable(),
  /** Email finished digest runs to the account address. */
  emailDigests: z.boolean(),
  /** Push a notification when an approval is waiting. */
  notifyApprovals: z.boolean(),
  /** Push a notification when a run fails. */
  notifyFailures: z.boolean(),
  /** Which Claude model writes drafts, when a key is connected. */
  aiModel: z.enum(["claude-haiku-5-5", "claude-sonnet-5-5"]),
  /** The person's own notes on how their posts should sound. */
  writingStyle: z.string().max(1500).nullable(),
});
export type UserSettings = z.infer<typeof UserSettings>;

export const AutomationTemplate = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  defaultSchedule: ScheduleConfig.nullable(),
  triggerType: TriggerType,
  steps: z.array(z.string()),
  integrations: z.array(z.string()),
  approvalPoints: z.array(z.string()),
});
export type AutomationTemplate = z.infer<typeof AutomationTemplate>;
