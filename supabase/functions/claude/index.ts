// Checks a person's Anthropic key with one tiny request, so a bad key or an empty account is found now and not
// at the first real run. The key is read from the vault here and never sent to the browser.
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1.23.0";
import { classifyError, DEFAULT_MODEL, isModel } from "../_shared/claude.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } };
  if (!who.user) return json({ error: "unauthorized" }, 401);
  const action = ((await req.json().catch(() => ({}))) as { action?: string }).action;
  if (action !== "test") return json({ error: "unknown action" }, 400);

  const { data: key } = await db.rpc("engine_get_anthropic_key", { p_user: who.user.id });
  if (typeof key !== "string" || !key)
    return json({ ok: false, reason: "no_key", message: "No Anthropic key is saved yet." });
  const { data: profile } = await db
    .from("profiles")
    .select("ai_model")
    .eq("id", who.user.id)
    .single();
  const model = isModel(profile?.ai_model) ? profile.ai_model : DEFAULT_MODEL;
  try {
    const client = new Anthropic({ apiKey: key, maxRetries: 0, timeout: 20_000 });
    await client.messages.create({
      model,
      max_tokens: 16,
      messages: [{ role: "user", content: "Reply with the word ready." }],
      output_config: { effort: "low" },
    } as never);
    return json({ ok: true, model });
  } catch (e) {
    const f = classifyError(e);
    return json({ ok: false, reason: f.reason, message: f.message });
  }
});
