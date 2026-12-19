// The run engine's worker. pg_cron wakes it every minute (see the run engine migration).
// It creates scheduled runs, claims runs, and executes their plans one step at a time.
// State changes go through the engine_* database functions, so each step and its event are saved together.
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1.23.0";
import {
  assess,
  blockedUrl,
  DEFAULT_FEEDS,
  draftProblem,
  isPrivateIp,
  nextRunAt,
  nextStep,
  pageDetail,
  parseFeed,
  digestEmail,
  templateDraft,
  templateOptions,
  tooSimilar,
  type FeedItem,
  type PlanStep,
  type SourcePrefs,
  type Scored,
} from "./engine.ts";
import { publishApproved, type Stored } from "../_shared/publish.ts";
import { X_API } from "../_shared/xapi.ts";
import { sendEmail } from "../_shared/email.ts";
import { generateVapid, sendPush } from "../_shared/webpush.ts";
import {
  classifyError,
  DEFAULT_MODEL,
  isModel,
  writePosts,
  type ClaudeFailure,
  type Model,
} from "../_shared/claude.ts";
import { fetchPostMetrics } from "../_shared/xmetrics.ts";
import { approvalMessage, tg } from "../_shared/telegram.ts";
import { needsRefresh, refreshTokens } from "../_shared/xapi.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const { data: ok } = await db.rpc("engine_verify_secret", {
    p: req.headers.get("x-worker-secret") ?? "",
  });
  if (ok !== true) return json({ error: "unauthorized" }, 401);
  try {
    return json(await tick());
  } catch (e) {
    console.error("tick failed", e);
    return json({ error: "tick failed" }, 500);
  }
});

type Run = { id: string; user_id: string; automation_id: string; version_id: string };

async function tick() {
  let scheduled = 0;
  const { data: due } = await db.rpc("engine_due_automations");
  for (const a of (due ?? []) as {
    id: string;
    next_run_at: string;
    schedule_config: { cron: string; timezone: string } | null;
  }[]) {
    // Missed runs are not replayed: the next time is worked out from now.
    const next = a.schedule_config
      ? nextRunAt(a.schedule_config.cron, a.schedule_config.timezone, new Date())
      : null;
    const fallback = new Date(Date.now() + 86_400_000);
    const { data: rid } = await db.rpc("engine_enqueue_scheduled", {
      p_automation: a.id,
      p_scheduled: a.next_run_at,
      p_next: (next ?? fallback).toISOString(),
    });
    if (rid) scheduled++;
  }

  const { data: claimed } = await db.rpc("engine_claim_runs", { p_limit: 5 });
  const runs = (claimed ?? []) as Run[];
  for (const run of runs) {
    try {
      await executeRun(run);
    } catch (e) {
      console.error("run failed", run.id, e);
      await db.rpc("engine_finish_run", {
        p_run: run.id,
        p_status: "FAILED",
        p_summary: "The run stopped because of an internal error. Nothing was published.",
        p_error: { code: "ENGINE_ERROR", message: "Internal error." },
      });
    }
  }
  let pushed = 0;
  try {
    pushed = await drainPush();
  } catch (e) {
    console.error("push failed", e);
  }
  let results = 0;
  let chats = 0;
  try {
    results = await drainMetrics();
  } catch (e) {
    console.error("metrics failed", e);
  }
  try {
    chats = await drainChat();
  } catch (e) {
    console.error("chat failed", e);
  }
  return { scheduled, claimed: runs.length, pushed, results, chats };
}

/** The key pair that signs notifications. Made on the first tick and kept in the vault. */
async function vapid() {
  let { data } = await db.rpc("engine_get_vapid");
  if (!data) {
    const k = await generateVapid();
    await db.rpc("engine_set_vapid", { p_public: k.public, p_private: k.private });
    ({ data } = await db.rpc("engine_get_vapid"));
  }
  return {
    public: data.public as string,
    private: data.private as string,
    subject: Deno.env.get("PUSH_SUBJECT") ?? "https://automation-command-centre.vercel.app",
  };
}

/** Sends queued notifications to the person's devices. A device the browser has dropped is forgotten. */
async function drainPush(): Promise<number> {
  const key = await vapid();
  const { data } = await db.rpc("engine_claim_push", { p_limit: 20 });
  let sent = 0;
  for (const n of (data ?? []) as {
    id: string;
    kind: string;
    title: string;
    body: string;
    url: string;
    subs: { endpoint: string; p256dh: string; auth: string }[];
  }[]) {
    for (const sub of n.subs) {
      const out = await sendPush(
        fetch,
        sub,
        { title: n.title, body: n.body, url: n.url, tag: `${n.kind}:${n.id}` },
        key,
      );
      if (out.ok) sent++;
      else if (out.gone) await db.rpc("engine_drop_push", { p_endpoint: sub.endpoint });
    }
  }
  return sent;
}

// What X reports about posts that went out: once after an hour, a day and a week. Each read costs
// a little, so it counts toward the spending limit and stops when the limit is reached.
const READ_COST = 0.005;

async function drainMetrics(): Promise<number> {
  const { data } = await db.rpc("engine_posts_needing_metrics", { p_limit: 5 });
  const apiBase = Deno.env.get("X_API_BASE") ?? X_API;
  let taken = 0;
  for (const p of (data ?? []) as {
    draft_id: string;
    user_id: string;
    post_id: string;
    slot: string;
  }[]) {
    if (
      (await db.rpc("engine_over_limit", { p_user: p.user_id, p_extra: READ_COST })).data === true
    )
      continue;
    let tokens =
      ((await db.rpc("engine_get_x_tokens", { p_user: p.user_id })).data as Stored | null) ?? null;
    if (!tokens) continue; // X is not connected; try again later
    if (needsRefresh(tokens)) {
      try {
        const fresh = await refreshTokens(
          fetch,
          {
            clientId: Deno.env.get("X_CLIENT_ID") ?? "",
            clientSecret: Deno.env.get("X_CLIENT_SECRET") ?? "",
            redirectUri: "",
            apiBase,
          },
          tokens.refresh_token,
        );
        tokens = { ...fresh, user_id: tokens.user_id, username: tokens.username };
        const { data: i } = await db
          .from("integrations")
          .select("account_label, scopes")
          .eq("user_id", p.user_id)
          .eq("provider", "x")
          .maybeSingle();
        await db.rpc("engine_store_x_tokens", {
          p_user: p.user_id,
          p_tokens: tokens,
          p_label: i?.account_label ?? `@${tokens.username}`,
          p_scopes: i?.scopes ?? [],
        });
      } catch {
        continue;
      }
    }
    const out = await fetchPostMetrics(fetch, apiBase, tokens.access_token, p.post_id);
    if (!out.ok && (out.reason === "auth" || out.reason === "rate" || out.reason === "credits"))
      continue; // try again later
    await db.rpc("engine_record_metrics", {
      p_draft: p.draft_id,
      p_slot: p.slot,
      p_likes: out.ok ? out.metrics.likes : null,
      p_reposts: out.ok ? out.metrics.reposts : null,
      p_replies: out.ok ? out.metrics.replies : null,
      p_quotes: out.ok ? out.metrics.quotes : null,
      p_impressions: out.ok ? out.metrics.impressions : null,
      p_error: out.ok ? null : out.message,
      p_cost: out.ok ? READ_COST : 0,
    });
    taken++;
  }
  return taken;
}

// Drafts waiting for approval, sent to the person's Telegram with Approve and Reject buttons.
async function drainChat(): Promise<number> {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token) return 0;
  const { data } = await db.rpc("engine_claim_chat", { p_limit: 10 });
  let sent = 0;
  for (const m of (data ?? []) as {
    chatId: number;
    approvalId: string;
    revision: number;
    text: string;
    automation: string;
    expiresAt: string;
  }[]) {
    const msg = approvalMessage({
      id: m.approvalId,
      revision: m.revision,
      text: m.text,
      automation: m.automation,
      expiresAt: m.expiresAt,
    });
    const out = await tg(fetch, token, "sendMessage", {
      chat_id: m.chatId,
      text: msg.text,
      reply_markup: { inline_keyboard: msg.keyboard },
    });
    if (out.ok) sent++;
  }
  return sent;
}

class StepError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

type Step = {
  step_key: string;
  attempt: number;
  status: string;
  output: Record<string, unknown> | null;
};

const nameOf = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);

async function executeRun(run: Run) {
  const { data: version } = await db
    .from("automation_versions")
    .select("plan")
    .eq("id", run.version_id)
    .single();
  const plan = (version!.plan as { steps: PlanStep[] }).steps;

  for (let guard = 0; guard < 20; guard++) {
    const { data: rows } = await db
      .from("execution_steps")
      .select("step_key, attempt, status, output")
      .eq("run_id", run.id);
    const steps = (rows ?? []) as Step[];
    const next = nextStep(plan, steps);
    if (next.kind === "wait") return;
    if (next.kind === "done") {
      const mailed = await emailDigest(run, plan, steps);
      await db.rpc("engine_finish_run", {
        p_run: run.id,
        p_status: "COMPLETED",
        p_summary:
          completionSummary(plan, steps) +
          (mailed === "sent"
            ? " Emailed to you."
            : mailed === "failed"
              ? " The email was not sent."
              : ""),
      });
      return;
    }

    const { step, attempt } = next;
    const outputOf = (key: string) =>
      steps
        .filter((s) => s.step_key === key && s.status === "COMPLETED")
        .sort((a, b) => b.attempt - a.attempt)[0]?.output ?? null;
    const record = (
      status: string,
      output: unknown = null,
      error: unknown = null,
      message: string | null = null,
    ) =>
      db.rpc("engine_record_step", {
        p_run: run.id,
        p_key: step.key,
        p_name: nameOf(step.key),
        p_type: step.type,
        p_attempt: attempt,
        p_status: status,
        p_input: null,
        p_output: output,
        p_error: error,
        p_message: message,
      });

    // Approval and publish steps record their own start.
    if (step.type !== "x.publish" && step.type !== "approval.request") await record("RUNNING");
    try {
      const result = await runStep(run, step, attempt, plan, outputOf);
      if (result.kind === "park") return; // an approval is waiting; the person's decision resumes the run
      if (result.kind === "published-blocked") return; // the failure was recorded with the run
      if (result.kind === "stop") {
        // Nothing worth posting: skip what is left and finish cleanly.
        await record("COMPLETED", result.output, null, result.message);
        const later = plan.slice(plan.findIndex((p) => p.key === step.key) + 1);
        for (const s of later) {
          await db.rpc("engine_record_step", {
            p_run: run.id,
            p_key: s.key,
            p_name: nameOf(s.key),
            p_type: s.type,
            p_attempt: 1,
            p_status: "SKIPPED",
            p_input: null,
            p_output: null,
            p_error: null,
            p_message: null,
          });
        }
        await db.rpc("engine_finish_run", {
          p_run: run.id,
          p_status: "COMPLETED",
          p_summary: result.summary,
        });
        return;
      }
      await record("COMPLETED", result.output, null, result.message ?? null);
    } catch (e) {
      const err = e instanceof StepError ? e : new StepError("STEP_ERROR", "The step failed.");
      if (!(e instanceof StepError)) console.error("step error", step.key, e);
      await record(
        "FAILED",
        null,
        { code: err.code, message: err.message },
        `${nameOf(step.key)} failed: ${err.message}`,
      );
      await db.rpc("engine_finish_run", {
        p_run: run.id,
        p_status: "FAILED",
        p_summary: `${nameOf(step.key)} failed: ${err.message}`,
        p_error: { stepKey: step.key, code: err.code, message: err.message },
      });
      return;
    }
  }
}

type Result =
  | { kind: "ok"; output: Record<string, unknown>; message?: string }
  | { kind: "stop"; output: Record<string, unknown>; message: string; summary: string }
  | { kind: "park" }
  | { kind: "published-blocked" };

async function runStep(
  run: Run,
  step: PlanStep,
  attempt: number,
  plan: PlanStep[],
  outputOf: (key: string) => Record<string, unknown> | null,
): Promise<Result> {
  const cfg = step.config ?? {};
  const chosenOf = () =>
    (
      outputOf(plan.find((p) => p.type === "sources.assess")?.key ?? "") as {
        chosen?: Scored[];
      } | null
    )?.chosen ?? [];
  switch (step.type) {
    case "research.web":
      return { kind: "ok", output: await research(cfg) };

    case "sources.assess": {
      const rs = plan.find((p) => p.type === "research.web");
      const research = outputOf(rs?.key ?? "") as { items?: FeedItem[] } | null;
      const topics = (rs?.config?.topics as string[] | undefined) ?? [];
      const { data: prefs } = await db.rpc("engine_source_preferences", { p_user: run.user_id });
      const chosen = await enrich(
        assess(
          research?.items ?? [],
          topics,
          new Date(),
          3,
          (prefs as SourcePrefs | null) ?? { blocked: [], preferred: [] },
        ),
      );
      const output = { considered: research?.items?.length ?? 0, chosen };
      if (!chosen.length) {
        return {
          kind: "stop",
          output,
          message: "No source was good enough",
          summary: "Nothing worth posting today. The run ended without a draft.",
        };
      }
      return {
        kind: "ok",
        output,
        message: `Kept ${chosen.length} of ${output.considered} sources`,
      };
    }

    case "content.generate": {
      const chosen = chosenOf();
      if (cfg.platform !== "x")
        return { kind: "ok", output: { text: digest(chosen, String(cfg.platform ?? "digest")) } };
      const d = await draft(run, chosen, 0, null);
      // Other posts a person can switch to when reviewing. Only the template can offer these for free.
      const alternatives =
        d.alternatives ?? (d.provider.startsWith("template") ? templateOptions(chosen) : []);
      return { kind: "ok", output: { text: d.text, provider: d.provider, alternatives } };
    }

    case "content.validate": {
      const gen = plan.find((p) => p.type === "content.generate");
      if (gen?.config?.platform !== "x") return { kind: "ok", output: { checked: false } };
      const chosen = chosenOf();
      let current = outputOf(gen.key) as { text: string; provider: string };
      const { data: prior } = await db
        .from("content_drafts")
        .select("content")
        .eq("user_id", run.user_id)
        .neq("run_id", run.id)
        .gte("created_at", new Date(Date.now() - 90 * 86_400_000).toISOString());
      const previous = (prior ?? []).map((p: { content: string }) => p.content);
      const attempts: { text: string; problem: string }[] = [];
      // Redraft up to twice, then fail clearly.
      for (let i = 0; i <= 2; i++) {
        const problem = draftProblem(current.text) ?? tooSimilar(current.text, previous);
        if (!problem)
          return {
            kind: "ok",
            output: { text: current.text, provider: current.provider, attempts },
          };
        attempts.push({ text: current.text, problem });
        if (i === 2) break;
        const d = await draft(run, chosen, i + 1, problem);
        current = { text: d.text, provider: d.provider };
      }
      throw new StepError(
        "VALIDATION_FAILED",
        `No valid post after 2 redrafts. Last problem: ${attempts[attempts.length - 1]!.problem}`,
      );
    }

    case "approval.request": {
      const valid = outputOf(plan.find((p) => p.type === "content.validate")?.key ?? "") as {
        text: string;
        provider: string;
      } | null;
      const chosen = chosenOf();
      if (!valid?.text) throw new StepError("NO_DRAFT", "There is no draft to approve.");
      const { data: profile } = await db
        .from("profiles")
        .select("default_approval_expiry_hours")
        .eq("id", run.user_id)
        .single();
      const hours = Number(cfg.expiresInHours ?? profile?.default_approval_expiry_hours ?? 24);
      const { data: x } = await db
        .from("integrations")
        .select("account_label")
        .eq("user_id", run.user_id)
        .eq("provider", "x")
        .eq("status", "CONNECTED")
        .maybeSingle();
      const proposed = {
        action: "Publish a post to X",
        targetAccount: x?.account_label ?? "X is not connected",
        provider: valid.provider,
        alternatives: (
          (
            outputOf(plan.find((p) => p.type === "content.generate")?.key ?? "") as {
              alternatives?: { label: string; text: string }[];
            } | null
          )?.alternatives ?? []
        )
          .filter((o) => o.text !== valid.text && !draftProblem(o.text))
          .slice(0, 3),
        sources: chosen.map((c) => ({
          title: c.title,
          url: c.link,
          date: (c.date ?? "").slice(0, 10),
          score: c.score,
        })),
      };
      await db.rpc("engine_create_approval", {
        p_run: run.id,
        p_step_key: step.key,
        p_text: valid.text,
        p_proposed: proposed,
        p_expires: new Date(Date.now() + hours * 3_600_000).toISOString(),
      });
      return { kind: "park" };
    }

    case "x.publish": {
      const { data: d } = await db
        .from("content_drafts")
        .select("id")
        .eq("run_id", run.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .single();
      const draftId = d!.id as string;
      // Approved for later: hold the run until then, without recording a step or failing it.
      const { data: sched } = await db
        .from("approvals")
        .select("publish_after")
        .eq("run_id", run.id)
        .eq("status", "APPROVED")
        .order("reviewed_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const after = sched?.publish_after ? Date.parse(sched.publish_after as string) : 0;
      if (after > Date.now()) {
        await db.rpc("engine_defer_run", { p_run: run.id, p_until: new Date(after).toISOString() });
        return { kind: "published-blocked" };
      }
      await db.rpc("engine_record_step", {
        p_run: run.id,
        p_key: step.key,
        p_name: "Publish",
        p_type: step.type,
        p_attempt: attempt,
        p_status: "RUNNING",
        p_input: null,
        p_output: null,
        p_error: null,
        p_message: null,
      });
      // Post exactly what the person approved, read again from the approval record.
      const { data: ap } = await db
        .from("approvals")
        .select("approved_action")
        .eq("run_id", run.id)
        .eq("status", "APPROVED")
        .order("reviewed_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const text = (ap?.approved_action as { text?: string } | null)?.text ?? "";
      if (!text || draftProblem(text)) {
        await db.rpc("engine_publish_failed", {
          p_run: run.id,
          p_draft: draftId,
          p_code: "NO_APPROVED_TEXT",
          p_message: "There is no valid approved text to post.",
          p_attempt: attempt,
        });
        return { kind: "published-blocked" };
      }
      // The monthly spending limit is checked before anything that costs money.
      const postCost = /https?:\/\/\S+/.test(text) ? 0.2 : 0.015;
      const capped = await db.rpc("engine_over_limit", { p_user: run.user_id, p_extra: postCost });
      if (capped.data === true) {
        await db.rpc("engine_publish_failed", {
          p_run: run.id,
          p_draft: draftId,
          p_code: "SPEND_LIMIT",
          p_message:
            "this post would pass your monthly spending limit. Raise it in Settings, then retry.",
          p_attempt: attempt,
        });
        return { kind: "published-blocked" };
      }
      const apiBase = Deno.env.get("X_API_BASE") ?? X_API;
      await publishApproved(
        {
          f: fetch,
          apiBase,
          now: () => Date.now(),
          cfg: {
            clientId: Deno.env.get("X_CLIENT_ID") ?? "",
            clientSecret: Deno.env.get("X_CLIENT_SECRET") ?? "",
            redirectUri: "",
            apiBase,
          },
          claim: async () =>
            (await db.rpc("engine_begin_publish", { p_draft: draftId })).data === true,
          draftStatus: async () =>
            (await db.from("content_drafts").select("status").eq("id", draftId).single()).data
              ?.status ?? "",
          integrationStatus: async () =>
            (
              await db
                .from("integrations")
                .select("status")
                .eq("user_id", run.user_id)
                .eq("provider", "x")
                .maybeSingle()
            ).data?.status ?? null,
          getTokens: async () =>
            ((await db.rpc("engine_get_x_tokens", { p_user: run.user_id }))
              .data as Stored | null) ?? null,
          saveTokens: async (t) => {
            const { data: i } = await db
              .from("integrations")
              .select("account_label, scopes")
              .eq("user_id", run.user_id)
              .eq("provider", "x")
              .maybeSingle();
            await db.rpc("engine_store_x_tokens", {
              p_user: run.user_id,
              p_tokens: t,
              p_label: i?.account_label ?? `@${t.username}`,
              p_scopes: i?.scopes ?? [],
            });
          },
          markXError: async (m) =>
            void (await db.rpc("engine_x_error", { p_user: run.user_id, p_message: m })),
          fail: async (code, message) =>
            void (await db.rpc("engine_publish_failed", {
              p_run: run.id,
              p_draft: draftId,
              p_code: code,
              p_message: message,
              p_attempt: attempt,
            })),
          unknown: async (message) =>
            void (await db.rpc("engine_publish_unknown", {
              p_run: run.id,
              p_draft: draftId,
              p_message: message,
              p_attempt: attempt,
            })),
          succeeded: async (postId, url, cost) =>
            void (await db.rpc("engine_publish_succeeded", {
              p_run: run.id,
              p_draft: draftId,
              p_post_id: postId,
              p_url: url,
              p_attempt: attempt,
              p_cost: cost,
            })),
        },
        text,
      );
      return { kind: "published-blocked" }; // every outcome is recorded with the run
    }

    default:
      throw new StepError("UNKNOWN_STEP", `Unknown step type “${step.type}”.`);
  }
}

// ---------------------------------------------------------------------------------------------
// Research. Only public http(s) addresses, with a size and time limit. Page text is data only.
// ---------------------------------------------------------------------------------------------

async function research(cfg: Record<string, unknown>) {
  if (cfg.mode === "links") return checkLinks((cfg.urls as string[] | undefined) ?? []);
  const feeds = ((cfg.feeds as string[] | undefined) ?? DEFAULT_FEEDS).slice(0, 8);
  const results = await Promise.all(
    feeds.map(async (url) => {
      try {
        const items = parseFeed(await fetchText(url), url);
        return { url, ok: true, count: items.length, items };
      } catch (e) {
        return {
          url,
          ok: false,
          count: 0,
          items: [] as FeedItem[],
          error: e instanceof Error ? e.message : "failed",
        };
      }
    }),
  );
  if (results.every((r) => !r.ok))
    throw new StepError("RESEARCH_FAILED", "None of the feeds could be read.");
  const items = results
    .flatMap((r) => r.items)
    .sort((a, b) => (Date.parse(b.date ?? "") || 0) - (Date.parse(a.date ?? "") || 0))
    .slice(0, 60);
  return { feeds: results.map(({ url, ok, count, error }) => ({ url, ok, count, error })), items };
}

async function checkLinks(urls: string[]) {
  const checked = await Promise.all(
    urls.slice(0, 40).map(async (url) => {
      const why = blockedUrl(url);
      if (why) return { url, ok: false, status: null, error: why };
      try {
        const res = await fetch(url, {
          method: "HEAD",
          redirect: "manual",
          signal: AbortSignal.timeout(8000),
        });
        return { url, ok: res.status < 400, status: res.status };
      } catch {
        return { url, ok: false, status: null, error: "unreachable" };
      }
    }),
  );
  return { checked: checked.length, failed: checked.filter((c) => !c.ok).length, results: checked };
}

/**
 * Reads each chosen article page for what it says about itself, so a post can use more than the feed's
 * thin summary. A page that cannot be read is simply left as it was. Same address checks as feeds.
 */
async function enrich(chosen: Scored[]): Promise<Scored[]> {
  return Promise.all(
    chosen.map(async (c) => {
      try {
        const detail = pageDetail(await fetchText(c.link, 2, "text/html,*/*"));
        return detail ? { ...c, detail } : c;
      } catch {
        return c;
      }
    }),
  );
}

async function fetchText(
  url: string,
  hops = 3,
  accept = "application/rss+xml, application/atom+xml, text/xml, */*",
): Promise<string> {
  const why = blockedUrl(url);
  if (why) throw new Error(why);
  await assertPublicDns(new URL(url).hostname);
  const res = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
    headers: {
      "User-Agent": "automation-command-centre/1 (feed reader)",
      Accept: accept,
    },
  });
  if ([301, 302, 303, 307, 308].includes(res.status)) {
    const to = res.headers.get("location");
    if (!to || hops <= 0) throw new Error("Too many redirects.");
    return fetchText(new URL(to, url).toString(), hops - 1, accept); // every hop is checked again
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const reader = res.body?.getReader();
  if (!reader) throw new Error("Empty response.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 1_000_000) {
      await reader.cancel();
      throw new Error("Response too large.");
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}

/** Rejects a name that resolves to a private address. Skipped where DNS lookups are unavailable. */
async function assertPublicDns(host: string) {
  if (/^[\d.]+$/.test(host) || host.includes(":")) return;
  for (const type of ["A", "AAAA"] as const) {
    try {
      const ips = await Deno.resolveDns(host, type);
      if (ips.some((ip) => isPrivateIp(String(ip))))
        throw new Error("Resolves to a private network address.");
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Resolves")) throw e;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Drafting. With a Claude API key, Claude writes three posts from the sources in the person's own
// style. Without one, or if Claude cannot help, a template restates a source. Either way the text is only
// a proposal: code checks it and a person approves it.
// ---------------------------------------------------------------------------------------------

type Draft = { text: string; provider: string; alternatives?: { label: string; text: string }[] };

/** The person's own key from the vault, or the project-wide secret if there is one. */
async function anthropicKey(userId: string): Promise<string | undefined> {
  const { data } = await db.rpc("engine_get_anthropic_key", { p_user: userId });
  if (typeof data === "string" && data) return data;
  return Deno.env.get("ANTHROPIC_API_KEY") || undefined;
}

const WHY: Record<string, string> = {
  rejected: "key rejected",
  no_credit: "no credit left",
  rate: "rate limited",
  declined: "declined",
  bad_reply: "unusable reply",
  cut_off: "reply cut off",
  other: "no answer",
};

async function draft(
  run: Run,
  chosen: Scored[],
  n: number,
  problem: string | null,
): Promise<Draft> {
  const template = (why?: string): Draft => ({
    text: templateDraft(chosen, n),
    provider: why ? `template (Claude unavailable: ${why})` : "template (no AI provider connected)",
  });
  const key = await anthropicKey(run.user_id);
  if (!key) return template();
  const capped = await db.rpc("engine_over_limit", { p_user: run.user_id, p_extra: 0 });
  if (capped.data === true) {
    throw new StepError(
      "SPEND_LIMIT",
      "Stopped: your monthly spending limit is reached. Raise it in Settings, then retry.",
    );
  }
  const { data: profile } = await db
    .from("profiles")
    .select("ai_model, writing_style")
    .eq("id", run.user_id)
    .single();
  const model: Model = isModel(profile?.ai_model) ? profile.ai_model : DEFAULT_MODEL;
  const { data: prior } = await db
    .from("content_drafts")
    .select("content")
    .eq("user_id", run.user_id)
    .neq("run_id", run.id)
    .gte("created_at", new Date(Date.now() - 90 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(8);
  const client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 45_000 });
  const record = (out: {
    usage?: { input_tokens?: number; output_tokens?: number };
    costUsd?: number;
  }) =>
    db.from("usage_records").insert({
      user_id: run.user_id,
      run_id: run.id,
      provider: "anthropic",
      model,
      input_tokens: out.usage?.input_tokens ?? null,
      output_tokens: out.usage?.output_tokens ?? null,
      cost_usd: out.costUsd ?? 0,
    });
  try {
    const out = await writePosts((p) => client.messages.create(p as never) as never, model, {
      sources: chosen.map((c) => ({ title: c.title, link: c.link, text: c.detail ?? c.summary })),
      style: (profile?.writing_style as string | null) ?? null,
      recent: ((prior ?? []) as { content: string }[]).map((p) => p.content),
      problem,
    });
    await record(out);
    const good = out.options.filter((o) => !draftProblem(o.text));
    if (!good.length) return template("its posts did not pass the checks");
    return { text: good[0]!.text, provider: `claude ${model}`, alternatives: good.slice(1, 3) };
  } catch (e) {
    const f = classifyError(e) as ClaudeFailure & {
      usage?: { input_tokens?: number; output_tokens?: number };
      costUsd?: number;
    };
    if (f.costUsd) await record(f);
    console.error("claude draft failed", f.reason);
    return template(WHY[f.reason] ?? "no answer");
  }
}

function digest(chosen: Scored[], kind: string): string {
  if (!chosen.length) return "Nothing to report.";
  const lines = chosen.map((c) => `- ${c.title} (${c.link})`);
  return `${kind === "report" ? "Report" : "Digest"}: ${chosen.length} sources\n${lines.join("\n")}`;
}

/**
 * A finished digest is emailed to the person when they turned on "Email me digests" in Settings. It is
 * recorded as its own step so the run shows what happened. A problem with email never fails the run.
 */
async function emailDigest(
  run: Run,
  plan: PlanStep[],
  steps: Step[],
): Promise<"sent" | "failed" | "off"> {
  const gen = plan.find((p) => p.type === "content.generate");
  if (!gen || gen.config?.platform !== "digest") return "off";
  if (steps.some((s) => s.step_key === "email" && s.status === "COMPLETED")) return "sent";
  const { data: profile } = await db
    .from("profiles")
    .select("email, email_digests")
    .eq("id", run.user_id)
    .single();
  if (!profile?.email_digests) return "off";
  const step = (status: string, message: string, error: unknown = null, output: unknown = null) =>
    db.rpc("engine_record_step", {
      p_run: run.id,
      p_key: "email",
      p_name: "Email",
      p_type: "email.send",
      p_attempt: 1,
      p_status: status,
      p_input: null,
      p_output: output,
      p_error: error,
      p_message: message,
    });
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) {
    await step("SKIPPED", "Email not sent: email delivery is not set up for this app");
    return "failed";
  }
  const assessKey = plan.find((p) => p.type === "sources.assess")?.key ?? "";
  const chosen =
    (
      steps.find((s) => s.step_key === assessKey && s.status === "COMPLETED")?.output as {
        chosen?: Scored[];
      } | null
    )?.chosen ?? [];
  if (!chosen.length) return "off";
  await step("RUNNING", "Email started");
  const mail = digestEmail(chosen, new Date());
  const out = await sendEmail(fetch, {
    apiKey,
    from: Deno.env.get("EMAIL_FROM") ?? "Other <onboarding@resend.dev>",
    to: profile.email as string,
    ...mail,
    idempotencyKey: `digest-${run.id}`,
  });
  if (out.ok) {
    await step("COMPLETED", "Digest emailed to you", null, { sources: chosen.length });
    return "sent";
  }
  await step("FAILED", `Email not sent: ${out.message}`, {
    code: "EMAIL_FAILED",
    message: out.message,
  });
  return "failed";
}

function completionSummary(plan: PlanStep[], steps: Step[]): string {
  if (plan.some((p) => p.type === "x.publish")) return "Published after approval.";
  const gen = plan.find((p) => p.type === "content.generate");
  const out = gen
    ? steps.find((s) => s.step_key === gen.key && s.status === "COMPLETED")?.output
    : null;
  const n = (out as { text?: string } | null)?.text?.split("\n").length ?? 1;
  return `Completed. ${Math.max(0, n - 1)} sources saved.`;
}
