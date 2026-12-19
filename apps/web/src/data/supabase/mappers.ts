import type {
  Approval,
  Automation,
  AutomationEvent,
  ContentDraft,
  ExecutionStep,
  Integration,
  Run,
  SourceRef,
} from "@acc/contracts";
import { containsLink } from "@acc/contracts";

/** Row shapes as PostgREST returns them (snake_case). Only the columns the screens use. */
type Json = Record<string, unknown>;

export type AutomationRow = {
  id: string;
  name: string;
  description: string | null;
  status: Automation["status"];
  trigger_type: Automation["triggerType"];
  schedule_config: Automation["schedule"];
  template_id: string | null;
  next_run_at: string | null;
  active_version: number | null;
  created_at: string;
  updated_at: string;
};

export type RunRow = {
  id: string;
  automation_id: string;
  triggered_by: Run["triggeredBy"];
  status: Run["status"];
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  summary: string;
  error: Run["error"];
  created_at: string;
  automations: { name: string } | null;
  automation_versions: { version: number } | null;
};

export type StepRow = {
  id: string;
  run_id: string;
  step_key: string;
  attempt: number;
  name: string;
  step_type: string;
  status: ExecutionStep["status"];
  input: Json | null;
  output: Json | null;
  error: ExecutionStep["error"];
  started_at: string | null;
  completed_at: string | null;
};

export type EventRow = {
  id: string;
  position: number | string;
  user_id: string;
  automation_id: string;
  run_id: string | null;
  sequence: number | null;
  type: AutomationEvent["type"];
  payload: Json;
  occurred_at: string;
  automations: { name: string } | null;
};

export type ApprovalRow = {
  id: string;
  run_id: string;
  draft_id: string | null;
  step_key: string;
  status: Approval["status"];
  proposed_action: Json;
  approved_action: Json | null;
  note: string | null;
  expires_at: string;
  reviewed_at: string | null;
  publish_after: string | null;
  created_at: string;
  automation_runs: { automation_id: string; automations: { name: string } | null } | null;
};

export type DraftRow = {
  id: string;
  run_id: string | null;
  automation_id: string;
  revision: number;
  content: string;
  original_content: string | null;
  status: ContentDraft["status"];
  published_url: string | null;
};

export type IntegrationRow = {
  provider: string;
  status: Integration["status"];
  account_label: string | null;
  scopes: string[];
  last_error: string | null;
  connected_at: string | null;
};

export const mapAutomation = (r: AutomationRow, lastRunId: string | null): Automation => ({
  id: r.id,
  name: r.name,
  description: r.description ?? "",
  status: r.status,
  triggerType: r.trigger_type,
  schedule: r.schedule_config ?? null,
  templateId: r.template_id,
  nextRunAt: r.next_run_at,
  lastRunId,
  activeVersion: r.active_version,
  demo: false,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const mapRun = (r: RunRow, usage: { tokens: number; costUsd: number } | undefined): Run => ({
  id: r.id,
  automationId: r.automation_id,
  automationName: r.automations?.name ?? "",
  version: r.automation_versions?.version ?? 1,
  triggeredBy: r.triggered_by,
  status: r.status,
  startedAt: r.started_at,
  completedAt: r.completed_at,
  durationMs: r.duration_ms,
  summary: r.summary,
  error: r.error,
  tokens: usage?.tokens ?? 0,
  costUsd: usage?.costUsd ?? 0,
  demo: false,
  createdAt: r.created_at,
});

export const mapStep = (r: StepRow): ExecutionStep => ({
  id: r.id,
  runId: r.run_id,
  stepKey: r.step_key,
  attempt: r.attempt,
  name: r.name,
  type: r.step_type,
  status: r.status,
  input: r.input,
  output: r.output,
  error: r.error,
  startedAt: r.started_at,
  completedAt: r.completed_at,
});

export const mapEvent = (r: EventRow): AutomationEvent => ({
  id: r.id,
  position: String(r.position),
  userId: r.user_id,
  automationId: r.automation_id,
  automationName: r.automations?.name ?? "",
  runId: r.run_id,
  sequence: r.sequence,
  type: r.type,
  occurredAt: r.occurred_at,
  message: typeof r.payload?.message === "string" ? r.payload.message : r.type,
  payload: r.payload ?? {},
});

function sourcesOf(proposed: Json): SourceRef[] {
  const raw = proposed.sources;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (s): s is SourceRef =>
      !!s &&
      typeof s === "object" &&
      typeof (s as SourceRef).title === "string" &&
      typeof (s as SourceRef).url === "string",
  );
}

function alternativesOf(proposed: Json): { label: string; text: string }[] {
  const raw = proposed.alternatives;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (a): a is { label: string; text: string } =>
        !!a &&
        typeof a === "object" &&
        typeof (a as { label?: unknown }).label === "string" &&
        typeof (a as { text?: unknown }).text === "string",
    )
    .slice(0, 3);
}

export const mapApproval = (r: ApprovalRow): Approval => ({
  id: r.id,
  runId: r.run_id,
  automationId: r.automation_runs?.automation_id ?? "",
  automationName: r.automation_runs?.automations?.name ?? "",
  draftId: r.draft_id ?? "",
  stepKey: r.step_key,
  status: r.status,
  action:
    typeof r.proposed_action.action === "string" ? r.proposed_action.action : "Publish a post to X",
  targetAccount:
    typeof r.proposed_action.targetAccount === "string" ? r.proposed_action.targetAccount : "",
  expiresAt: r.expires_at,
  reviewedAt: r.reviewed_at,
  note: r.note,
  approvedText: typeof r.approved_action?.text === "string" ? r.approved_action.text : null,
  draftedBy:
    typeof r.proposed_action.provider === "string" ? r.proposed_action.provider : undefined,
  publishAfter: r.publish_after,
  createdAt: r.created_at,
  demo: false,
});

export const mapDraft = (r: DraftRow, proposed: Json = {}): ContentDraft => ({
  id: r.id,
  runId: r.run_id ?? "",
  automationId: r.automation_id,
  revision: r.revision,
  originalText: r.original_content ?? r.content,
  text: r.content,
  status: r.status,
  sources: sourcesOf(proposed),
  alternatives: alternativesOf(proposed),
  containsLink: containsLink(r.content),
  postUrl: r.published_url,
});

/** Integrations the product knows about. A row exists only once someone connects one. */
export const INTEGRATION_CATALOG: { provider: string; name: string; reason: string }[] = [
  { provider: "x", name: "X", reason: "Needs an X developer app, which is not set up yet." },
  { provider: "github", name: "GitHub", reason: "Planned for a later release." },
  { provider: "rss", name: "RSS", reason: "Planned for a later release." },
  { provider: "email", name: "Email", reason: "Planned for a later release." },
  { provider: "slack", name: "Slack", reason: "Planned for a later release." },
];

const SCOPE_MEANING: Record<string, string> = {
  "tweet.read": "Read your own posts, to avoid repeats and to check whether a post went out",
  "tweet.write": "Publish a post, only after you approve it",
  "users.read": "Show the connected account name",
  "offline.access": "Stay connected without signing in again",
};

/** xConfigured: whether the server has an X app set up, which is what makes X connectable. */
export function mapIntegrations(rows: IntegrationRow[], xConfigured = false): Integration[] {
  return INTEGRATION_CATALOG.map((c) => {
    const row = rows.find((r) => r.provider === c.provider);
    const available = c.provider === "x" && xConfigured;
    return {
      provider: c.provider,
      name: c.name,
      status: row?.status ?? "DISCONNECTED",
      accountLabel: row?.account_label ?? null,
      scopes: (row?.scopes ?? []).map((scope) => ({ scope, allows: SCOPE_MEANING[scope] ?? "" })),
      lastError: row?.last_error ?? null,
      connectedAt: row?.connected_at ?? null,
      available,
      unavailableReason: available
        ? undefined
        : c.provider === "x"
          ? "X is not set up on the server yet. It needs an X developer app."
          : c.reason,
      demo: false,
    };
  });
}
