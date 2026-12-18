// A small X (Twitter) API client: OAuth 2.0 with PKCE, token refresh, create post, recent posts.
// Pure: it takes `fetch` as an argument, so tests use a fake X and never touch a real account.

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const X_AUTHORIZE_URL = "https://x.com/i/oauth2/authorize";
export const X_API = "https://api.x.com";
/** The fewest permissions this needs: post, read own posts, know who is connected, stay connected. */
export const X_SCOPES = ["tweet.read", "tweet.write", "users.read", "offline.access"];

export type Config = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  apiBase?: string;
};
export type Tokens = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  scope: string;
};

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function codeChallenge(verifier: string): Promise<string> {
  return b64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
}

export function authorizeUrl(c: Config, state: string, challenge: string): string {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    scope: X_SCOPES.join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${X_AUTHORIZE_URL}?${q}`;
}

async function tokenRequest(
  f: Fetch,
  c: Config,
  body: Record<string, string>,
  now: number,
): Promise<Tokens> {
  const res = await f(`${c.apiBase ?? X_API}/2/oauth2/token`, {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(`${c.clientId}:${c.clientSecret}`)}`,
    },
    body: new URLSearchParams(body),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!res.ok || !json.access_token || !json.refresh_token) throw new XError("token", res.status);
  return {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expires_at: now + (json.expires_in ?? 7200) * 1000,
    scope: json.scope ?? X_SCOPES.join(" "),
  };
}

export class XError extends Error {
  constructor(
    public kind: string,
    public status: number,
  ) {
    super(`X ${kind} failed (${status})`);
  }
}

export const exchangeCode = (
  f: Fetch,
  c: Config,
  code: string,
  verifier: string,
  now = Date.now(),
) =>
  tokenRequest(
    f,
    c,
    {
      grant_type: "authorization_code",
      code,
      redirect_uri: c.redirectUri,
      code_verifier: verifier,
      client_id: c.clientId,
    },
    now,
  );

/** Refresh tokens rotate: the new pair replaces the old one. */
export const refreshTokens = (f: Fetch, c: Config, refresh: string, now = Date.now()) =>
  tokenRequest(
    f,
    c,
    { grant_type: "refresh_token", refresh_token: refresh, client_id: c.clientId },
    now,
  );

export async function getMe(
  f: Fetch,
  base: string,
  accessToken: string,
): Promise<{ id: string; username: string }> {
  const res = await f(`${base}/2/users/me`, {
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: { id?: string; username?: string };
  };
  if (!res.ok || !json.data?.id || !json.data.username) throw new XError("profile", res.status);
  return { id: json.data.id, username: json.data.username };
}

export async function revoke(f: Fetch, c: Config, token: string): Promise<void> {
  await f(`${c.apiBase ?? X_API}/2/oauth2/revoke`, {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(`${c.clientId}:${c.clientSecret}`)}`,
    },
    body: new URLSearchParams({ token, client_id: c.clientId }),
  }).catch(() => undefined);
}

export type PostOutcome =
  | { kind: "posted"; id: string; url: string }
  // X refused: the post is certainly not live, so it is safe to retry later.
  | {
      kind: "rejected";
      reason: "auth" | "rate" | "duplicate" | "forbidden" | "credits" | "invalid";
      message: string;
    }
  // We cannot tell whether it went out (timeout, server error, odd reply). Never retry blindly.
  | { kind: "unknown"; message: string };

export async function createPost(
  f: Fetch,
  base: string,
  token: string,
  text: string,
  username: string,
): Promise<PostOutcome> {
  let res: Response;
  try {
    res = await f(`${base}/2/tweets`, {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch {
    return {
      kind: "unknown",
      message: "X did not answer in time, so it is not clear whether the post went out.",
    };
  }
  const body = (await res.json().catch(() => null)) as {
    data?: { id?: string };
    detail?: string;
    title?: string;
  } | null;
  if (res.status === 200 || res.status === 201) {
    const id = body?.data?.id;
    return id
      ? { kind: "posted", id, url: `https://x.com/${username}/status/${id}` }
      : { kind: "unknown", message: "X accepted the request but returned no post id." };
  }
  // X's short error title (for example "Payment Required") is public and safe to show. The body is not shown.
  const note =
    typeof body?.title === "string" && body.title.length <= 60
      ? ` (${body.title.replace(/[^\w .,'-]/g, "")})`
      : "";
  if (res.status === 401)
    return {
      kind: "rejected",
      reason: "auth",
      message: "X rejected the access token. Reconnect X, then retry.",
    };
  if (res.status === 402)
    return {
      kind: "rejected",
      reason: "credits",
      message: `X says this developer account has no credits${note}. Add credits in the X Developer Portal, then retry.`,
    };
  if (res.status === 429)
    return {
      kind: "rejected",
      reason: "rate",
      message: "X is rate limiting this app. Try again later.",
    };
  if (res.status === 403) {
    return /duplicate/i.test(body?.detail ?? "")
      ? {
          kind: "rejected",
          reason: "duplicate",
          message: `X refused the post as a duplicate of a recent one${note}.`,
        }
      : {
          kind: "rejected",
          reason: "forbidden",
          message: `X refused the post (HTTP 403)${note}. Check the app's permissions and credits.`,
        };
  }
  if (res.status >= 400 && res.status < 500)
    return {
      kind: "rejected",
      reason: "invalid",
      message: `X refused the post (HTTP ${res.status})${note}.`,
    };
  return {
    kind: "unknown",
    message: "X had an error, so it is not clear whether the post went out.",
  };
}

/** Looks through the account's latest posts for this exact text since a moment. Settles an unclear outcome. */
export async function findRecentPost(
  f: Fetch,
  base: string,
  token: string,
  userId: string,
  text: string,
  sinceMs: number,
): Promise<{ id: string } | null> {
  try {
    const res = await f(`${base}/2/users/${userId}/tweets?max_results=10&tweet.fields=created_at`, {
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      data?: { id: string; text: string; created_at?: string }[];
    };
    const hit = (body.data ?? []).find(
      (t) =>
        t.text.trim() === text.trim() && (!t.created_at || Date.parse(t.created_at) >= sinceMs),
    );
    return hit ? { id: hit.id } : null;
  } catch {
    return null;
  }
}

export const needsRefresh = (t: Tokens, now = Date.now()) => t.expires_at - now < 5 * 60_000;
