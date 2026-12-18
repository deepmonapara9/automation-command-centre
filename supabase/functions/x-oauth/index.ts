// Connects and disconnects X. Three jobs on one address, which is also X's callback:
//   GET  ?health            -> whether the X app's secrets are set (never the values)
//   POST {action:"start"}   -> signed-in user: returns the X sign-in address
//   GET  ?code=&state=      -> X sends the person back here; trades the code for tokens
//   POST {action:"disconnect"} -> signed-in user: revokes and deletes the tokens
// Tokens go straight into the vault. They are never logged, returned or stored in a table.
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  authorizeUrl,
  codeChallenge,
  exchangeCode,
  getMe,
  randomToken,
  revoke,
  X_API,
  type Config,
} from "../_shared/xapi.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const SITE = Deno.env.get("SITE_URL") ?? "https://automation-command-centre.vercel.app";
const clientId = Deno.env.get("X_CLIENT_ID") ?? "";
const clientSecret = Deno.env.get("X_CLIENT_SECRET") ?? "";
const apiBase = Deno.env.get("X_API_BASE") ?? X_API;
const cfg: Config = {
  clientId,
  clientSecret,
  redirectUri: `${Deno.env.get("SUPABASE_URL")}/functions/v1/x-oauth`,
  apiBase,
};
const configured = clientId !== "" && clientSecret !== "";

const cors = {
  "Access-Control-Allow-Origin": SITE,
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  Vary: "Origin",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });
const back = (result: string) => Response.redirect(`${SITE}/integrations?x=${result}`, 302);

async function userOf(req: Request): Promise<string | null> {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await db.auth.getUser(jwt);
  return data.user?.id ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const url = new URL(req.url);

  if (req.method === "GET" && url.searchParams.has("health")) return json({ configured });

  if (req.method === "GET") return callback(url);

  if (req.method === "POST") {
    const user = await userOf(req);
    if (!user) return json({ error: "Sign in first." }, 401);
    const { action } = (await req.json().catch(() => ({}))) as { action?: string };
    if (action === "start") return start(user);
    if (action === "disconnect") return disconnect(user);
    return json({ error: "Unknown action." }, 400);
  }
  return json({ error: "Method not allowed." }, 405);
});

async function start(user: string) {
  if (!configured) return json({ error: "X is not set up on the server yet." }, 503);
  const state = randomToken(24);
  const verifier = randomToken(48);
  const { error } = await db.rpc("engine_start_oauth", {
    p_user: user,
    p_state: state,
    p_verifier: verifier,
  });
  if (error) return json({ error: "Could not start the connection." }, 500);
  return json({ url: authorizeUrl(cfg, state, await codeChallenge(verifier)) });
}

async function callback(url: URL) {
  if (!configured) return back("failed");
  if (url.searchParams.get("error")) return back("denied");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return back("failed");
  // The state proves this person started the sign-in here. It works once and expires in 10 minutes.
  const { data } = await db.rpc("engine_take_oauth", { p_state: state });
  const row = (data as { user_id: string; code_verifier: string }[] | null)?.[0];
  if (!row) return back("expired");
  try {
    const tokens = await exchangeCode(fetch, cfg, code, row.code_verifier);
    const me = await getMe(fetch, apiBase, tokens.access_token);
    const { error } = await db.rpc("engine_store_x_tokens", {
      p_user: row.user_id,
      p_tokens: { ...tokens, user_id: me.id, username: me.username },
      p_label: `@${me.username}`,
      p_scopes: tokens.scope.split(" ").filter(Boolean),
    });
    if (error) throw new Error("store failed");
    return back("connected");
  } catch (e) {
    console.error("x connect failed:", e instanceof Error ? e.message : "unknown");
    return back("failed");
  }
}

async function disconnect(user: string) {
  const { data } = await db.rpc("engine_get_x_tokens", { p_user: user });
  const tokens = data as { access_token?: string; refresh_token?: string } | null;
  if (configured && tokens?.access_token) await revoke(fetch, cfg, tokens.access_token);
  await db.rpc("engine_clear_x_tokens", { p_user: user });
  return json({ ok: true });
}
