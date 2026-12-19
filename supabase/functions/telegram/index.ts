// Telegram webhook and the app's link/unlink calls.
//  - Telegram posts updates here. They are accepted only with the secret Telegram was given when the webhook was set.
//  - The app calls here with the signed-in person's token to start linking.
// Approving from a chat takes two taps, and acts exactly as the person would in the app.
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  confirmMessage,
  parseCallback,
  startCode,
  tg,
  approvalMessage,
} from "../_shared/telegram.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
// The app calls this from the browser, so the browser's pre-flight check must be answered.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });

// The bot token: an Edge Function secret if one is set, otherwise the one kept in the vault.
async function botToken(): Promise<string | undefined> {
  const fromEnv = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (fromEnv) return fromEnv;
  const { data } = await db.rpc("engine_get_telegram_token");
  return typeof data === "string" && data ? data : undefined;
}

// Sends the approval messages that are waiting. Called every minute by the database.
async function drain(token: string): Promise<number> {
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

async function webhookSecret(): Promise<string> {
  const { data } = await db.rpc("engine_get_telegram_secret");
  if (typeof data === "string" && data) return data;
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  await db.rpc("engine_set_telegram_secret", { p: fresh });
  return ((await db.rpc("engine_get_telegram_secret")).data as string) ?? fresh;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const token = await botToken();

  // From the database's timer.
  const worker = req.headers.get("x-worker-secret");
  if (worker) {
    const { data: ok } = await db.rpc("engine_verify_secret", { p: worker });
    if (ok !== true) return json({ error: "unauthorized" }, 401);
    const body = (await req.json().catch(() => ({}))) as { action?: string };
    if (body.action === "setup") {
      // Checks the token with Telegram and points the bot at this function.
      if (!token) return json({ ok: false, error: "not_configured" });
      const me = await tg(fetch, token, "getMe", {});
      const username = (me.result as { username?: string } | undefined)?.username;
      if (!me.ok || !username) return json({ ok: false, error: "bad_token" });
      const hook = await tg(fetch, token, "setWebhook", {
        url: `${URL_}/functions/v1/telegram`,
        secret_token: await webhookSecret(),
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: true,
      });
      return json({
        ok: hook.ok,
        botUsername: username,
        error: hook.ok ? undefined : "webhook_failed",
      });
    }
    return json({ sent: token ? await drain(token) : 0 });
  }

  // From Telegram.
  const header = req.headers.get("x-telegram-bot-api-secret-token");
  if (header) {
    if (!token || header !== (await webhookSecret())) return json({ error: "unauthorized" }, 401);
    try {
      await handleUpdate(token, await req.json());
    } catch (e) {
      console.error("telegram update failed", e);
    }
    return json({ ok: true }); // Telegram only needs to know it arrived
  }

  // From the app, for a signed-in person.
  const auth = req.headers.get("authorization") ?? "";
  const jwt = auth.replace(/^Bearer\s+/i, "");
  const { data: who } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } };
  if (!who.user) return json({ error: "unauthorized" }, 401);
  const action = ((await req.json().catch(() => ({}))) as { action?: string }).action;
  if (action !== "link") return json({ error: "unknown action" }, 400);

  if (!token) return json({ ok: false, error: "not_configured" });
  const me = await tg(fetch, token, "getMe", {});
  const username = (me.result as { username?: string } | undefined)?.username;
  if (!me.ok || !username) return json({ ok: false, error: "bad_token" });
  const hook = await tg(fetch, token, "setWebhook", {
    url: `${URL_}/functions/v1/telegram`,
    secret_token: await webhookSecret(),
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: true,
  });
  if (!hook.ok) return json({ ok: false, error: "webhook_failed" });
  const userDb = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data: code, error } = await userDb.rpc("create_telegram_link_code");
  if (error || typeof code !== "string") return json({ ok: false, error: "code_failed" });
  return json({
    ok: true,
    botUsername: username,
    code,
    deepLink: `https://t.me/${username}?start=${code}`,
  });
});

type Update = {
  message?: { chat?: { id?: number; type?: string }; text?: string };
  callback_query?: {
    id: string;
    data?: string;
    message?: { chat?: { id?: number }; message_id?: number };
  };
};

async function handleUpdate(token: string, u: Update) {
  const say = (chat: number, text: string) =>
    tg(fetch, token, "sendMessage", { chat_id: chat, text });

  if (u.message?.chat?.id !== undefined && u.message.chat.type === "private") {
    const chat = u.message.chat.id;
    const code = startCode(u.message.text);
    if (code) {
      const { data: ok } = await db.rpc("engine_link_telegram", { p_code: code, p_chat: chat });
      await say(
        chat,
        ok === true
          ? "Linked. Drafts that need approval will appear here, with buttons."
          : "That link did not work, or it expired. Start again from Settings in the app.",
      );
    } else {
      await say(
        chat,
        "I send drafts for approval. Link this chat from Settings in the app, then use the buttons on each draft.",
      );
    }
    return;
  }

  const cb = u.callback_query;
  const chat = cb?.message?.chat?.id;
  const messageId = cb?.message?.message_id;
  if (!cb || chat === undefined || messageId === undefined) return;
  const answer = (text: string) =>
    tg(fetch, token, "answerCallbackQuery", { callback_query_id: cb.id, text });
  const edit = (text: string, keyboard: unknown[][] = []) =>
    tg(fetch, token, "editMessageText", {
      chat_id: chat,
      message_id: messageId,
      text,
      reply_markup: { inline_keyboard: keyboard },
    });

  const act = parseCallback(cb.data);
  if (!act) return void (await answer("That button is not valid."));

  const { data: info } = await db.rpc("engine_chat_approval", { p_chat: chat, p_approval: act.id });
  if (!info) return void (await answer("This chat is not linked to that draft."));
  const state = info as { status: string; revision: number; text: string; expired: boolean };
  if (state.status !== "PENDING" || state.expired) {
    await answer("Already settled.");
    return void (await edit(
      `This draft is no longer waiting (${state.expired && state.status === "PENDING" ? "expired" : state.status.toLowerCase()}).`,
    ));
  }

  if (act.kind === "a") {
    if (act.revision !== state.revision) {
      await answer("The draft changed.");
      return void (await edit(
        "The draft changed after this message was sent. Open the app to review the latest version.",
      ));
    }
    const m = confirmMessage({ id: act.id, revision: state.revision, text: state.text });
    await answer("Confirm to post.");
    return void (await edit(m.text, m.keyboard));
  }
  if (act.kind === "x") {
    const m = approvalMessage({
      id: act.id,
      revision: state.revision,
      text: state.text,
      automation: "this automation",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    await answer("Cancelled.");
    return void (await edit(`Draft waiting for your decision:\n\n${state.text}`, m.keyboard));
  }

  const decision = act.kind === "y" ? "approve" : "reject";
  const { data: res } = await db.rpc("engine_chat_decide", {
    p_chat: chat,
    p_approval: act.id,
    p_decision: decision,
    p_revision: act.revision ?? state.revision,
  });
  const r = res as { ok?: boolean; error?: string; message?: string };
  if (r?.ok) {
    await answer(decision === "approve" ? "Approved." : "Rejected.");
    return void (await edit(
      decision === "approve"
        ? `Approved. It will be posted within a minute:\n\n${state.text}`
        : "Rejected. Nothing was posted.",
    ));
  }
  await answer(r?.message ?? "That did not work.");
  await edit(
    r?.error === "stale"
      ? "The draft changed. Open the app to review the latest version."
      : `Not done: ${r?.message ?? "try again in the app."}`,
  );
}
