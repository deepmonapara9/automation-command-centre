import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import type {
  AnalyticsPeriod,
  Approval,
  ApprovalDecisionError,
  Automation,
  AutomationDetail,
  EventFilter,
  Plan,
  Repositories,
  Result,
  Run,
  RunFilter,
  UserSettings,
} from "@acc/contracts";
import { nextRunAt, planForTemplate, spendState, TEMPLATES, validatePlan } from "@acc/contracts";
import { createClient } from "@/lib/supabase/browser";
import { buildAnalytics, localDay } from "../analytics";
import { dataVersion } from "../version";
import {
  mapApproval,
  mapAutomation,
  mapDraft,
  mapEvent,
  mapIntegrations,
  mapRun,
  mapStep,
  type ApprovalRow,
  type AutomationRow,
  type DraftRow,
  type EventRow,
  type IntegrationRow,
  type RunRow,
  type StepRow,
} from "./mappers";

const RUN_SELECT = "*, automations(name), automation_versions(version)";
const EVENT_SELECT = "*, automations(name)";
const APPROVAL_SELECT = "*, automation_runs(automation_id, automations(name))";
type PostResultSlotRow = {
  slot: "1h" | "24h" | "7d";
  taken_at: string;
  likes: number | null;
  reposts: number | null;
  replies: number | null;
  quotes: number | null;
  impressions: number | null;
  error: string | null;
};

const NOT_LIVE =
  "Failure explanations arrive in release 4, and connecting X needs an X developer app. Neither is live yet.";

let client: SupabaseClient | null = null;
const sb = (): SupabaseClient => (client ??= createClient());

/** Our own database functions raise messages written for people. Anything else stays generic. */
function problem(e: PostgrestError): { error: string; message: string } {
  switch (e.code) {
    case "22023":
      return { error: "invalid", message: e.message };
    case "P0002":
      return { error: "not_found", message: e.message };
    case "40001":
      return { error: "stale", message: e.message };
    case "28000":
      return { error: "auth", message: "Your session has ended. Sign in again." };
    default:
      return { error: "failed", message: "Something went wrong. Try again." };
  }
}

const ok = <T>(value: T) => ({ ok: true as const, value });
const fail = <E extends string>(error: E, message: string) => ({
  ok: false as const,
  error,
  message,
});
const failFrom = (e: PostgrestError) => {
  const p = problem(e);
  return fail(p.error, p.message);
};

/** A thrown error becomes the screen's error state, with nothing raw shown. */
function check<T>(res: { data: T | null; error: PostgrestError | null }): T {
  if (res.error) throw new Error("Could not load your data. Try again.");
  return res.data as T;
}

const done = <T>(value: T): T => {
  dataVersion.bump();
  return value;
};

/** Token and cost totals per run, from usage records (written by the server). */
async function usageByRun(runIds: string[]) {
  const usage = new Map<string, { tokens: number; costUsd: number }>();
  const xCost: Record<string, number> = {};
  if (!runIds.length) return { usage, xCost };
  const rows = check(
    await sb()
      .from("usage_records")
      .select("run_id, provider, input_tokens, output_tokens, cost_usd")
      .in("run_id", runIds),
  ) as {
    run_id: string;
    provider: string;
    input_tokens: number | null;
    output_tokens: number | null;
    cost_usd: number | string | null;
  }[];
  for (const u of rows) {
    const cost = Number(u.cost_usd ?? 0);
    if (u.provider === "x") {
      xCost[u.run_id] = (xCost[u.run_id] ?? 0) + cost;
      continue;
    }
    const cur = usage.get(u.run_id) ?? { tokens: 0, costUsd: 0 };
    cur.tokens += (u.input_tokens ?? 0) + (u.output_tokens ?? 0);
    cur.costUsd += cost;
    usage.set(u.run_id, cur);
  }
  return { usage, xCost };
}

async function loadRuns(
  filter?: RunFilter,
  since?: string,
): Promise<{ runs: Run[]; xCost: Record<string, number> }> {
  let q = sb()
    .from("automation_runs")
    .select(RUN_SELECT)
    .order("created_at", { ascending: false })
    .limit(500);
  if (filter?.automationId) q = q.eq("automation_id", filter.automationId);
  if (filter?.status) q = q.eq("status", filter.status);
  if (since) q = q.gte("created_at", since);
  const rows = check(await q) as unknown as RunRow[];
  const { usage, xCost } = await usageByRun(rows.map((r) => r.id));
  return { runs: rows.map((r) => mapRun(r, usage.get(r.id))), xCost };
}

async function fetchRun(id: string): Promise<Run | null> {
  const row = check(
    await sb().from("automation_runs").select(RUN_SELECT).eq("id", id).maybeSingle(),
  ) as unknown as RunRow | null;
  return row ? mapRun(row, undefined) : null;
}

async function currentSettings(): Promise<UserSettings> {
  const { data: auth } = await sb().auth.getUser();
  if (!auth.user) throw new Error("Your session has ended. Sign in again.");
  const row = check(
    await sb()
      .from("profiles")
      .select(
        "name, email, timezone, default_approval_expiry_hours, monthly_limit_usd, email_digests, notify_approvals, notify_failures, ai_model, writing_style",
      )
      .eq("id", auth.user.id)
      .maybeSingle(),
  ) as {
    name: string | null;
    email: string;
    timezone: string;
    default_approval_expiry_hours: number;
    monthly_limit_usd: number | string | null;
    email_digests: boolean;
    notify_approvals: boolean;
    notify_failures: boolean;
    ai_model: "claude-haiku-5-5" | "claude-sonnet-5-5";
    writing_style: string | null;
  } | null;
  if (!row) throw new Error("Could not load your profile. Try again.");
  return {
    name: row.name ?? row.email.split("@")[0] ?? "You",
    email: row.email,
    timezone: row.timezone,
    requireApprovalForPublishing: true,
    defaultApprovalExpiryHours: row.default_approval_expiry_hours,
    monthlyLimitUsd: row.monthly_limit_usd === null ? null : Number(row.monthly_limit_usd),
    emailDigests: row.email_digests,
    notifyApprovals: row.notify_approvals,
    notifyFailures: row.notify_failures,
    aiModel: row.ai_model,
    writingStyle: row.writing_style,
  };
}

async function settleExpired(): Promise<void> {
  // Approvals past their time are settled before anything is read, so none shows as pending.
  const { data } = await sb().rpc("expire_approvals");
  if (typeof data === "number" && data > 0) dataVersion.bump();
}

/** The hidden automation that holds the posts a person writes. */
const COMPOSE_TEMPLATE = "tpl-compose";

const automationsRepo: Repositories["automations"] = {
  async list(filter) {
    let q = sb().from("automations").select("*").order("updated_at", { ascending: false });
    if (filter?.status) q = q.eq("status", filter.status);
    const text = filter?.query?.trim().replace(/[%,()*]/g, " ");
    if (text) q = q.or(`name.ilike.%${text}%,description.ilike.%${text}%`);
    const rows = check(await q) as unknown as AutomationRow[];
    const runs = check(
      await sb()
        .from("automation_runs")
        .select("id, automation_id")
        .order("created_at", { ascending: false })
        .limit(500),
    ) as { id: string; automation_id: string }[];
    const last = new Map<string, string>();
    for (const r of runs) if (!last.has(r.automation_id)) last.set(r.automation_id, r.id);
    return rows
      .filter((r) => r.template_id !== COMPOSE_TEMPLATE)
      .map((r) => mapAutomation(r, last.get(r.id) ?? null));
  },

  async get(id): Promise<AutomationDetail | null> {
    const row = check(
      await sb().from("automations").select("*").eq("id", id).maybeSingle(),
    ) as AutomationRow | null;
    if (!row) return null;
    const versions = check(
      await sb()
        .from("automation_versions")
        .select("version, plan")
        .eq("automation_id", id)
        .order("version", { ascending: false }),
    ) as { version: number; plan: Plan }[];
    const active = versions.find((v) => v.version === row.active_version) ?? versions[0];
    const { runs } = await loadRuns({ automationId: id });
    const plan: Plan = active?.plan ?? {
      version: 1,
      trigger: { type: row.trigger_type },
      steps: [],
    };
    return { automation: mapAutomation(row, runs[0]?.id ?? null), plan, runs };
  },

  async templates() {
    return TEMPLATES;
  },

  async create(input) {
    if (!input.name.trim()) return fail("invalid", "Give the automation a name.");
    if (input.triggerType === "SCHEDULE" && !input.schedule)
      return fail("invalid", "Choose a schedule.");
    const tpl = TEMPLATES.find((t) => t.id === input.templateId);
    if (!tpl) return fail("not_found", "Template not found.");
    const plan = planForTemplate(tpl.id, {
      type: input.triggerType,
      cron: input.schedule?.cron,
      timezone: input.schedule?.timezone,
    });
    if (!plan) return fail("not_found", "Template not found.");
    const errors = validatePlan(plan);
    if (errors.length) return fail("invalid", errors[0]!);
    const next =
      input.triggerType === "SCHEDULE" && input.schedule
        ? nextRunAt(input.schedule.cron, input.schedule.timezone, new Date())
        : null;
    const res = await sb().rpc("create_automation", {
      p_template: tpl.id,
      p_name: input.name,
      p_description: tpl.description,
      p_trigger: input.triggerType,
      p_schedule: input.schedule,
      p_plan: plan,
      p_next_run: next?.toISOString() ?? null,
    });
    if (res.error) return failFrom(res.error);
    const created = mapAutomation(res.data as AutomationRow, null);
    if (input.runNow) await automationsRepo.runNow(created.id);
    return done(ok(created));
  },

  async pause(id, runPolicy = "finish") {
    const res = await sb().rpc("set_automation_status", {
      p_id: id,
      p_action: "pause",
      p_run_policy: runPolicy,
    });
    if (res.error) return failFrom(res.error);
    return done(ok(mapAutomation(res.data as AutomationRow, null)));
  },

  async updateSettings(id, input) {
    const res = await sb().rpc("update_automation_settings", {
      p_automation: id,
      p_topics: input.topics,
      p_feeds: input.feeds,
    });
    if (res.error) return failFrom(res.error);
    return done(ok(mapAutomation(res.data as AutomationRow, null)));
  },

  async resume(id) {
    const row = check(
      await sb().from("automations").select("schedule_config").eq("id", id).maybeSingle(),
    ) as { schedule_config: Automation["schedule"] } | null;
    const s = row?.schedule_config;
    const next = s ? nextRunAt(s.cron, s.timezone, new Date()) : null;
    const res = await sb().rpc("set_automation_status", {
      p_id: id,
      p_action: "resume",
      p_next_run: next?.toISOString() ?? null,
    });
    if (res.error) return failFrom(res.error);
    return done(ok(mapAutomation(res.data as AutomationRow, null)));
  },

  async archive(id) {
    const res = await sb().rpc("set_automation_status", { p_id: id, p_action: "archive" });
    if (res.error) return failFrom(res.error);
    return done(ok(mapAutomation(res.data as AutomationRow, null)));
  },

  async runNow(id) {
    // The worker picks the run up within a minute. The key makes a double click start one run.
    const res = await sb().rpc("run_now", { p_automation: id, p_key: crypto.randomUUID() });
    if (res.error) return failFrom(res.error);
    const run = await fetchRun((res.data as { id: string }).id);
    return done(run ? ok(run) : fail("not_found", "Run not found."));
  },
};

const runsRepo: Repositories["runs"] = {
  async list(filter) {
    await settleExpired();
    return (await loadRuns(filter)).runs;
  },

  async get(id) {
    await settleExpired();
    const row = check(
      await sb().from("automation_runs").select(RUN_SELECT).eq("id", id).maybeSingle(),
    ) as unknown as RunRow | null;
    if (!row) return null;
    const { usage } = await usageByRun([id]);
    const steps = check(
      await sb()
        .from("execution_steps")
        .select("*")
        .eq("run_id", id)
        .order("created_at")
        .order("attempt"),
    ) as unknown as StepRow[];
    return { run: mapRun(row, usage.get(id)), steps: steps.map(mapStep), explanation: null };
  },

  async cancel(id) {
    const res = await sb().rpc("cancel_run", { p_id: id });
    if (res.error) return failFrom(res.error);
    const { data } = await sb()
      .from("automation_runs")
      .select(RUN_SELECT)
      .eq("id", id)
      .maybeSingle();
    return done(ok(mapRun(data as unknown as RunRow, undefined)));
  },

  async retry(id) {
    const res = await sb().rpc("retry_run", { p_run: id });
    if (res.error) return failFrom(res.error);
    const run = await fetchRun(id);
    return done(run ? ok(run) : fail("not_found", "Run not found."));
  },

  async resolvePublish(id, outcome, postUrl) {
    const res = await sb().rpc("resolve_publish", {
      p_run: id,
      p_outcome: outcome,
      p_url: postUrl?.trim() ? postUrl.trim() : null,
    });
    if (res.error) return failFrom(res.error);
    const run = await fetchRun(id);
    return done(run ? ok(run) : fail("not_found", "Run not found."));
  },

  async explain() {
    return fail("unavailable", "Failure explanations arrive in release 4.");
  },
};

const eventsRepo: Repositories["events"] = {
  async list(filter?: EventFilter) {
    await settleExpired();
    let q = sb()
      .from("automation_events")
      .select(EVENT_SELECT)
      .order("position", { ascending: false })
      .limit(500);
    if (filter?.automationId) q = q.eq("automation_id", filter.automationId);
    if (filter?.category) q = q.like("type", `${filter.category}.%`);
    if (filter?.from) q = q.gte("occurred_at", filter.from);
    if (filter?.to) q = q.lt("occurred_at", `${filter.to}T23:59:59.999Z`);
    let events = (check(await q) as unknown as EventRow[]).map(mapEvent);
    if (filter?.status) {
      const bad = (t: string) =>
        t.endsWith(".failed") || t === "approval.rejected" || t === "approval.expired";
      events = events.filter((e) => (filter.status === "failed" ? bad(e.type) : !bad(e.type)));
    }
    return events;
  },
};

async function loadApproval(id: string) {
  const row = check(
    await sb().from("approvals").select(APPROVAL_SELECT).eq("id", id).maybeSingle(),
  ) as unknown as ApprovalRow | null;
  if (!row) return null;
  const draftRow = row.draft_id
    ? (check(
        await sb().from("content_drafts").select("*").eq("id", row.draft_id).maybeSingle(),
      ) as DraftRow | null)
    : null;
  return {
    approval: mapApproval(row),
    draft: draftRow ? mapDraft(draftRow, row.proposed_action) : null,
  };
}

const asApprovalError = (e: string): ApprovalDecisionError =>
  e === "settled" || e === "expired" || e === "stale" || e === "not_found" ? e : "invalid";

type DecisionReply =
  { ok: true } | { ok: false; error: string; message: string; latest?: DraftRow };

async function decide(
  id: string,
  args: {
    p_decision: "approve" | "reject";
    p_text?: string;
    p_revision?: number;
    p_note?: string;
    p_publish_at?: string;
  },
): Promise<Result<Approval, ApprovalDecisionError>> {
  const res = await sb().rpc("decide_approval", { p_id: id, ...args });
  if (res.error) {
    const p = problem(res.error);
    return fail(asApprovalError(p.error), p.message);
  }
  const reply = res.data as DecisionReply;
  if (!reply.ok) {
    dataVersion.bump();
    const out = { ok: false as const, error: asApprovalError(reply.error), message: reply.message };
    return reply.latest ? { ...out, latest: mapDraft(reply.latest) } : out;
  }
  const full = await loadApproval(id);
  return done(full ? ok(full.approval) : fail("not_found", "Approval not found."));
}

const approvalsRepo: Repositories["approvals"] = {
  async list() {
    await settleExpired();
    const rows = check(
      await sb()
        .from("approvals")
        .select(APPROVAL_SELECT)
        .order("created_at", { ascending: false }),
    ) as unknown as ApprovalRow[];
    const all = rows.map(mapApproval);
    const pending = all
      .filter((a) => a.status === "PENDING")
      .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
    return [...pending, ...all.filter((a) => a.status !== "PENDING")];
  },

  async get(id) {
    await settleExpired();
    const full = await loadApproval(id);
    return full && full.draft ? { approval: full.approval, draft: full.draft } : null;
  },

  async editDraft(draftId, text) {
    const res = await sb().rpc("edit_draft", { p_id: draftId, p_text: text });
    if (res.error) return failFrom(res.error);
    return done(ok(mapDraft(res.data as DraftRow)));
  },

  approve: (id, input) =>
    decide(id, {
      p_decision: "approve",
      p_text: input.text,
      p_revision: input.revision,
      p_publish_at: input.publishAt,
    }),

  reject: (id, reason) => decide(id, { p_decision: "reject", p_note: reason }),
};

const postsRepo: Repositories["posts"] = {
  async compose(input) {
    const res = await sb().rpc("compose_post", {
      p_text: input.text,
      p_publish_at: input.publishAt ?? null,
      p_key: crypto.randomUUID(),
    });
    if (res.error) return failFrom(res.error);
    return done(ok({ runId: (res.data as { runId: string }).runId }));
  },

  async reschedule(approvalId, publishAt) {
    const res = await sb().rpc("reschedule_post", {
      p_approval: approvalId,
      p_publish_at: publishAt,
    });
    if (res.error) return failFrom(res.error);
    return done(ok(true as const));
  },
};

const X_FUNCTION = `${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""}/functions/v1/x-oauth`;

/** Whether the server has an X app set up. Only yes or no: no secret is ever returned. */
async function xConfigured(): Promise<boolean> {
  try {
    const res = await fetch(`${X_FUNCTION}?health`);
    return res.ok && ((await res.json()) as { configured?: boolean }).configured === true;
  } catch {
    return false;
  }
}

async function callX(
  action: "start" | "disconnect",
): Promise<{ ok: true; url?: string } | { ok: false; message: string }> {
  const { data } = await sb().auth.getSession();
  if (!data.session) return { ok: false, message: "Your session has ended. Sign in again." };
  try {
    const res = await fetch(X_FUNCTION, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${data.session.access_token}`,
      },
      body: JSON.stringify({ action }),
    });
    const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    return res.ok
      ? { ok: true, url: body.url }
      : { ok: false, message: body.error ?? "Something went wrong. Try again." };
  } catch {
    return { ok: false, message: "Could not reach the server. Try again." };
  }
}

const integrationsRepo: Repositories["integrations"] = {
  async list() {
    const [rows, configured] = await Promise.all([
      sb()
        .from("integrations")
        .select("provider, status, account_label, scopes, last_error, connected_at"),
      xConfigured(),
    ]);
    return mapIntegrations(check(rows) as IntegrationRow[], configured);
  },

  async connect(provider) {
    const hit = (await integrationsRepo.list()).find((i) => i.provider === provider);
    if (!hit) return fail("not_found", "Unknown integration.");
    if (!hit.available)
      return fail("unavailable", hit.unavailableReason ?? "That integration is not available yet.");
    const started = await callX("start");
    if (!started.ok) return fail("failed", started.message);
    // Off to X to sign in and approve. X sends the person back to the Integrations page.
    if (started.url && typeof window !== "undefined") window.location.assign(started.url);
    return ok(hit);
  },

  async disconnect(provider) {
    if (provider !== "x") return fail("unavailable", "Nothing is connected.");
    const res = await callX("disconnect");
    if (!res.ok) return fail("failed", res.message);
    const hit = (await integrationsRepo.list()).find((i) => i.provider === provider)!;
    return done(ok(hit));
  },
};

const analyticsRepo: Repositories["analytics"] = {
  async posts() {
    const drafts = check(
      await sb()
        .from("content_drafts")
        .select("id, content, published_url, published_at, automations(name)")
        .eq("status", "PUBLISHED")
        .order("published_at", { ascending: false })
        .limit(30),
    ) as unknown as {
      id: string;
      content: string;
      published_url: string | null;
      published_at: string | null;
      automations: { name: string } | null;
    }[];
    if (!drafts.length) return [];
    const metrics = check(
      await sb()
        .from("post_metrics")
        .select("draft_id, slot, taken_at, likes, reposts, replies, quotes, impressions, error")
        .in(
          "draft_id",
          drafts.map((d) => d.id),
        ),
    ) as unknown as (PostResultSlotRow & { draft_id: string })[];
    const order = { "1h": 0, "24h": 1, "7d": 2 } as const;
    return drafts.map((d) => ({
      draftId: d.id,
      automationName: d.automations?.name ?? "",
      text: d.content,
      url: d.published_url,
      publishedAt: d.published_at,
      slots: metrics
        .filter((m) => m.draft_id === d.id)
        .sort((a, b) => order[a.slot] - order[b.slot])
        .map((m) => ({
          slot: m.slot,
          takenAt: m.taken_at,
          likes: m.likes,
          reposts: m.reposts,
          replies: m.replies,
          quotes: m.quotes,
          impressions: m.impressions,
          error: m.error,
        })),
    }));
  },

  async spend() {
    const rows = check(await sb().rpc("my_spend")) as
      | { month_start: string; spent_usd: number | string; limit_usd: number | string | null }[]
      | null;
    const r = rows?.[0];
    if (!r) throw new Error("Could not load your spending. Try again.");
    const spentUsd = Number(r.spent_usd);
    const limitUsd = r.limit_usd === null ? null : Number(r.limit_usd);
    return { monthStart: r.month_start, spentUsd, limitUsd, state: spendState(spentUsd, limitUsd) };
  },

  async get(days: AnalyticsPeriod) {
    await settleExpired();
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const { runs, xCost } = await loadRuns(undefined, since);
    return buildAnalytics(days, runs, xCost, new Date());
  },

  async dashboard() {
    await settleExpired();
    const settings = await currentSettings();
    const today = localDay(new Date(), settings.timezone);
    const [automations, { runs }, approvals, events] = await Promise.all([
      automationsRepo.list(),
      loadRuns(),
      approvalsRepo.list(),
      eventsRepo.list(),
    ]);
    const todays = runs.filter((r) => localDay(new Date(r.createdAt), settings.timezone) === today);
    const finished = (rs: Run[]) =>
      rs.filter((r) => r.status === "COMPLETED" || r.status === "FAILED");
    const basis = finished(todays).length ? finished(todays) : finished(runs.slice(0, 50));
    const pending = approvals.filter((a) => a.status === "PENDING");
    return {
      activeAutomations: automations.filter((a) => a.status === "ACTIVE").length,
      runsToday: todays.length,
      successRate: basis.length
        ? basis.filter((r) => r.status === "COMPLETED").length / basis.length
        : 1,
      pendingApprovals: pending.length,
      recentEvents: events.slice(0, 8),
      activeList: automations.filter((a) => a.status === "ACTIVE"),
      pending,
    };
  },
};

const settingsRepo: Repositories["settings"] = {
  get: currentSettings,

  async update(patch) {
    const { data: auth } = await sb().auth.getUser();
    if (!auth.user) return fail("auth", "Your session has ended. Sign in again.");
    const change: Record<string, unknown> = {};
    if (patch.name !== undefined) {
      if (!patch.name.trim()) return fail("invalid", "Name cannot be empty.");
      change.name = patch.name.trim();
    }
    if (patch.timezone !== undefined) change.timezone = patch.timezone;
    if (patch.defaultApprovalExpiryHours !== undefined) {
      change.default_approval_expiry_hours = patch.defaultApprovalExpiryHours;
    }
    if (patch.aiModel !== undefined) {
      if (patch.aiModel !== "claude-haiku-5-5" && patch.aiModel !== "claude-sonnet-5-5")
        return fail("invalid", "Pick one of the listed models.");
      change.ai_model = patch.aiModel;
    }
    if (patch.writingStyle !== undefined) {
      const t = patch.writingStyle?.trim() ?? "";
      if (t.length > 1500) return fail("invalid", "Keep the style notes under 1,500 characters.");
      change.writing_style = t || null;
    }
    if (patch.notifyApprovals !== undefined)
      change.notify_approvals = patch.notifyApprovals === true;
    if (patch.notifyFailures !== undefined) change.notify_failures = patch.notifyFailures === true;
    if (patch.emailDigests !== undefined) change.email_digests = patch.emailDigests === true;
    if (patch.monthlyLimitUsd !== undefined) {
      const v = patch.monthlyLimitUsd;
      if (v !== null && !(v >= 0 && v <= 100000))
        return fail("invalid", "The limit must be between $0 and $100,000, or empty for no limit.");
      change.monthly_limit_usd = v === null ? null : Math.round(v * 100) / 100;
    }
    if (Object.keys(change).length) {
      const res = await sb().from("profiles").update(change).eq("id", auth.user.id);
      if (res.error) return failFrom(res.error);
    }
    return done(ok(await currentSettings()));
  },

  async resetDemo() {
    /* Real data is never reset from the screen. */
  },
};

const aiRepo: Repositories["ai"] = {
  async status() {
    const res = await sb().rpc("ai_key_status");
    const r = (res.data ?? {}) as { connected?: boolean; last4?: string | null };
    return { connected: r.connected === true, last4: r.last4 ?? null };
  },
  async saveKey(key) {
    const res = await sb().rpc("save_anthropic_key", { p_key: key });
    return res.error ? failFrom(res.error) : done(ok(true as const));
  },
  async removeKey() {
    const res = await sb().rpc("remove_anthropic_key");
    return res.error ? failFrom(res.error) : done(ok(true as const));
  },
  async test() {
    const { data, error } = await sb().functions.invoke("claude", { body: { action: "test" } });
    if (error) return fail("failed", "Could not reach the key check. Try again in a minute.");
    const r = data as { ok?: boolean; message?: string; model?: string };
    return r.ok && r.model
      ? ok({ model: r.model })
      : fail("failed", r.message ?? "The key check did not work.");
  },
};

const sourcesRepo: Repositories["sources"] = {
  async list() {
    const rows = check(
      await sb().from("source_preferences").select("host, kind").order("host"),
    ) as { host: string; kind: "blocked" | "preferred" }[];
    return rows;
  },
  async set(host, kind) {
    const res = await sb().rpc("set_source_preference", { p_host: host, p_kind: kind });
    return res.error ? failFrom(res.error) : done(ok(true as const));
  },
};

const chatRepo: Repositories["chat"] = {
  async status() {
    const row = check(await sb().from("telegram_links").select("linked_at").maybeSingle()) as {
      linked_at: string;
    } | null;
    return { linked: !!row, linkedAt: row?.linked_at ?? null };
  },
  async start() {
    const { data, error } = await sb().functions.invoke("telegram", { body: { action: "link" } });
    if (error) return fail("failed", "Could not reach Telegram setup. Try again in a minute.");
    const r = data as {
      ok?: boolean;
      error?: string;
      botUsername?: string;
      code?: string;
      deepLink?: string;
    };
    if (!r.ok || !r.botUsername || !r.code || !r.deepLink) {
      return fail(
        r.error ?? "failed",
        r.error === "not_configured"
          ? "Telegram is not set up yet: the bot token is missing on the server."
          : r.error === "bad_token"
            ? "The bot token was not accepted by Telegram."
            : "Telegram could not be linked. Try again.",
      );
    }
    return ok({ botUsername: r.botUsername, code: r.code, deepLink: r.deepLink });
  },
  async unlink() {
    const res = await sb().rpc("unlink_telegram");
    return res.error ? failFrom(res.error) : done(ok(true as const));
  },
};

const pushRepo: Repositories["push"] = {
  async publicKey() {
    const res = await sb().rpc("push_public_key");
    if (res.error) return null;
    return typeof res.data === "string" && res.data ? res.data : null;
  },
  async save(sub) {
    const res = await sb().rpc("save_push_subscription", {
      p_endpoint: sub.endpoint,
      p_p256dh: sub.p256dh,
      p_auth: sub.auth,
      p_ua: typeof navigator === "undefined" ? null : navigator.userAgent,
    });
    return res.error ? failFrom(res.error) : done(ok(true as const));
  },
  async sendTest() {
    const res = await sb().rpc("send_test_push");
    return res.error ? failFrom(res.error) : done(ok(true as const));
  },
  async remove(endpoint) {
    const res = await sb().rpc("remove_push_subscription", { p_endpoint: endpoint });
    return res.error ? failFrom(res.error) : done(ok(true as const));
  },
};

export const supabaseRepositories: Repositories = {
  capabilities: {
    runNow: true,
    retry: true,
    explainFailures: false,
    connectIntegrations: true,
    unavailableNote: NOT_LIVE,
  },
  automations: automationsRepo,
  runs: runsRepo,
  events: eventsRepo,
  approvals: approvalsRepo,
  integrations: integrationsRepo,
  analytics: analyticsRepo,
  settings: settingsRepo,
  push: pushRepo,
  sources: sourcesRepo,
  posts: postsRepo,
  chat: chatRepo,
  ai: aiRepo,
};
