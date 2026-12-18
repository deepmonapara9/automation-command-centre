import { describe, expect, it } from "vitest";
import {
  authorizeUrl,
  codeChallenge,
  createPost,
  exchangeCode,
  findRecentPost,
  getMe,
  needsRefresh,
  randomToken,
  refreshTokens,
  X_SCOPES,
  type Config,
  type Fetch,
} from "../../../../supabase/functions/_shared/xapi";

const cfg: Config = {
  clientId: "cid",
  clientSecret: "secret",
  redirectUri: "https://example.test/cb",
  apiBase: "https://x.test",
};
const reply =
  (status: number, body: unknown): Fetch =>
  async () =>
    new Response(JSON.stringify(body), { status });
const fails: Fetch = async () => {
  throw new Error("network");
};

describe("OAuth with PKCE", () => {
  it("builds the authorize address with the fewest scopes and a challenge", async () => {
    const verifier = randomToken();
    const url = new URL(authorizeUrl(cfg, "state1", await codeChallenge(verifier)));
    expect(url.origin + url.pathname).toBe("https://x.com/i/oauth2/authorize");
    expect(url.searchParams.get("scope")).toBe("tweet.read tweet.write users.read offline.access");
    expect(X_SCOPES).toHaveLength(4);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe("state1");
    expect(url.searchParams.get("client_secret")).toBeNull();
  });

  it("matches the PKCE example from the RFC", async () => {
    expect(await codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("random tokens are url-safe and different each time", () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(randomToken()).not.toBe(a);
  });

  it("exchanges a code for tokens, sending the secret only as Basic auth", async () => {
    let seen: { headers: Headers; body: string } | null = null;
    const f: Fetch = async (_u, init) => {
      seen = { headers: new Headers(init?.headers), body: String(init?.body) };
      return new Response(
        JSON.stringify({
          access_token: "a",
          refresh_token: "r",
          expires_in: 7200,
          scope: "tweet.read",
        }),
        { status: 200 },
      );
    };
    const t = await exchangeCode(f, cfg, "code1", "ver1", 1_000);
    expect(t).toMatchObject({
      access_token: "a",
      refresh_token: "r",
      expires_at: 1_000 + 7_200_000,
    });
    expect(seen!.headers.get("authorization")).toBe(`Basic ${btoa("cid:secret")}`);
    expect(seen!.body).toContain("code_verifier=ver1");
    expect(seen!.body).not.toContain("secret");
  });

  it("fails clearly when X refuses the code or the refresh", async () => {
    await expect(
      exchangeCode(reply(400, { error: "invalid_request" }), cfg, "c", "v"),
    ).rejects.toThrow(/token failed \(400\)/);
    await expect(refreshTokens(reply(401, {}), cfg, "old")).rejects.toThrow(/token failed \(401\)/);
  });

  it("knows when a token needs refreshing", () => {
    const t = { access_token: "a", refresh_token: "r", scope: "", expires_at: 10 * 60_000 };
    expect(needsRefresh(t, 0)).toBe(false);
    expect(needsRefresh(t, 6 * 60_000)).toBe(true);
  });

  it("reads who is connected", async () => {
    expect(
      await getMe(reply(200, { data: { id: "42", username: "tester" } }), "https://x.test", "tok"),
    ).toEqual({ id: "42", username: "tester" });
    await expect(getMe(reply(401, {}), "https://x.test", "tok")).rejects.toThrow(/profile failed/);
  });
});

describe("createPost: every X answer is classified as posted, rejected or unknown", () => {
  const post = (f: Fetch) => createPost(f, "https://x.test", "tok", "Hello", "tester");

  it("posted: returns the id and a link", async () => {
    expect(await post(reply(201, { data: { id: "99" } }))).toEqual({
      kind: "posted",
      id: "99",
      url: "https://x.com/tester/status/99",
    });
  });
  it("rejected means certainly not live", async () => {
    expect(await post(reply(401, {}))).toMatchObject({ kind: "rejected", reason: "auth" });
    expect(await post(reply(429, {}))).toMatchObject({ kind: "rejected", reason: "rate" });
    expect(
      await post(
        reply(403, { detail: "You are not allowed to create a Tweet with duplicate content." }),
      ),
    ).toMatchObject({ kind: "rejected", reason: "duplicate" });
    expect(await post(reply(403, { detail: "Forbidden" }))).toMatchObject({
      kind: "rejected",
      reason: "forbidden",
    });
    expect(await post(reply(400, {}))).toMatchObject({ kind: "rejected", reason: "invalid" });
  });
  it("names the no-credits case, and says which HTTP status and title X gave for anything else", async () => {
    expect(await post(reply(402, { title: "Payment Required" }))).toMatchObject({
      kind: "rejected",
      reason: "credits",
      message: expect.stringContaining("no credits (Payment Required)"),
    });
    const other = (await post(
      reply(422, { title: "Unprocessable Entity", detail: "SECRET-LOOKING-RAW-DETAIL" }),
    )) as { message: string };
    expect(other.message).toBe("X refused the post (HTTP 422) (Unprocessable Entity).");
    expect(other.message).not.toContain("SECRET-LOOKING");
    expect(((await post(reply(400, {}))) as { message: string }).message).toBe(
      "X refused the post (HTTP 400).",
    );
  });
  it("unknown: a server error, a network error or an odd success may mean it is live", async () => {
    expect(((await post(reply(500, {}))) as { kind: string }).kind).toBe("unknown");
    expect(((await post(reply(503, {}))) as { kind: string }).kind).toBe("unknown");
    expect(((await post(fails)) as { kind: string }).kind).toBe("unknown");
    expect(((await post(reply(201, { data: {} }))) as { kind: string }).kind).toBe("unknown");
  });
  it("sends exactly the approved text, as JSON, with the bearer token", async () => {
    let sent: { body: string; auth: string | null } | null = null;
    await createPost(
      async (_u, init) => {
        sent = { body: String(init?.body), auth: new Headers(init?.headers).get("authorization") };
        return new Response(JSON.stringify({ data: { id: "1" } }), { status: 201 });
      },
      "https://x.test",
      "tok",
      "Exactly this text",
      "tester",
    );
    expect(sent).toEqual({
      body: JSON.stringify({ text: "Exactly this text" }),
      auth: "Bearer tok",
    });
  });
});

describe("findRecentPost: settling an unclear outcome", () => {
  const tweets = (data: unknown[]): Fetch => reply(200, { data });
  const since = Date.parse("2026-12-18T10:00:00Z");

  it("finds the same text posted since the attempt", async () => {
    const f = tweets([{ id: "7", text: "Hello", created_at: "2026-12-18T10:00:05Z" }]);
    expect(await findRecentPost(f, "https://x.test", "tok", "42", "Hello", since)).toEqual({
      id: "7",
    });
  });
  it("ignores older posts with the same text, and different text", async () => {
    const f = tweets([
      { id: "1", text: "Hello", created_at: "2026-12-01T00:00:00Z" },
      { id: "2", text: "Something else", created_at: "2026-12-18T10:00:05Z" },
    ]);
    expect(await findRecentPost(f, "https://x.test", "tok", "42", "Hello", since)).toBeNull();
  });
  it("returns null, not a guess, when X cannot be read", async () => {
    expect(
      await findRecentPost(reply(500, {}), "https://x.test", "tok", "42", "Hello", since),
    ).toBeNull();
    expect(await findRecentPost(fails, "https://x.test", "tok", "42", "Hello", since)).toBeNull();
  });
});
