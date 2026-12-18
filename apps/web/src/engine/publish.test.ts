import { describe, expect, it } from "vitest";
import {
  publishApproved,
  type Deps,
  type Stored,
} from "../../../../supabase/functions/_shared/publish";
import type { Fetch } from "../../../../supabase/functions/_shared/xapi";

const NOW = Date.parse("2026-12-18T10:00:00Z");
const tokens = (over: Partial<Stored> = {}): Stored => ({
  access_token: "acc",
  refresh_token: "ref",
  scope: "",
  user_id: "42",
  username: "tester",
  expires_at: NOW + 3_600_000,
  ...over,
});

/** A fake world: records every effect so tests can see exactly what happened. */
function world(
  opts: {
    claim?: boolean;
    status?: string;
    integration?: string | null;
    tokens?: Stored | null;
    x?: Fetch;
  } = {},
) {
  const log: string[] = [];
  const calls: { url: string; method: string; body?: string }[] = [];
  const x: Fetch =
    opts.x ?? (async () => new Response(JSON.stringify({ data: { id: "99" } }), { status: 201 }));
  const f: Fetch = async (url, init) => {
    calls.push({
      url,
      method: init?.method ?? "GET",
      body: init?.body ? String(init.body) : undefined,
    });
    return x(url, init);
  };
  let stored = opts.tokens === undefined ? tokens() : opts.tokens;
  const deps: Deps = {
    f,
    apiBase: "https://x.test",
    now: () => NOW,
    cfg: { clientId: "c", clientSecret: "s", redirectUri: "https://cb", apiBase: "https://x.test" },
    claim: async () => (log.push("claim"), opts.claim ?? true),
    draftStatus: async () => opts.status ?? "APPROVED",
    integrationStatus: async () =>
      opts.integration === undefined ? "CONNECTED" : opts.integration,
    getTokens: async () => stored,
    saveTokens: async (t) => (log.push("saveTokens"), void (stored = t)),
    markXError: async (m) => void log.push(`xError:${m}`),
    fail: async (code) => void log.push(`fail:${code}`),
    unknown: async () => void log.push("unknown"),
    succeeded: async (id, url, cost) => void log.push(`succeeded:${id}:${url}:${cost}`),
  };
  const posts = () => calls.filter((c) => c.method === "POST" && c.url.endsWith("/2/tweets"));
  return { deps, log, calls, posts };
}

describe("publishApproved", () => {
  it("posts exactly the approved text, once, and records the id, link and cost", async () => {
    const w = world();
    expect(await publishApproved(w.deps, "Approved words")).toBe("published");
    expect(w.posts()).toHaveLength(1);
    expect(w.posts()[0]!.body).toBe(JSON.stringify({ text: "Approved words" }));
    expect(w.log).toContain("succeeded:99:https://x.com/tester/status/99:0.015");
  });

  it("charges the higher price when the post has a link", async () => {
    const w = world();
    await publishApproved(w.deps, "Read https://example.com/x");
    expect(w.log.some((l) => l.endsWith(":0.2"))).toBe(true);
  });

  it("does nothing, and says so, when X is not connected", async () => {
    for (const w of [
      world({ integration: null }),
      world({ integration: "ERROR" }),
      world({ tokens: null }),
    ]) {
      expect(await publishApproved(w.deps, "hi")).toBe("failed");
      expect(w.posts()).toHaveLength(0);
      expect(w.log).toContain("fail:X_NOT_CONNECTED");
    }
  });

  it("publish-once: a second worker that loses the claim never posts", async () => {
    const w = world({ claim: false, status: "PUBLISHING_BY_SOMEONE_ELSE" });
    expect(await publishApproved(w.deps, "hi")).toBe("busy");
    expect(w.calls).toHaveLength(0);
  });

  it("publish-once: if the post is already live, finishing the run posts nothing more", async () => {
    const w = world({ claim: false, status: "PUBLISHED" });
    expect(await publishApproved(w.deps, "hi")).toBe("published");
    expect(w.calls).toHaveLength(0);
  });

  it("publish-once: after a worker stopped mid-publish, a post that went out is found, not repeated", async () => {
    const x: Fetch = async (url) =>
      url.includes("/tweets?")
        ? new Response(
            JSON.stringify({ data: [{ id: "7", text: "hi", created_at: "2026-12-18T09:59:00Z" }] }),
            { status: 200 },
          )
        : new Response("{}", { status: 500 });
    const w = world({ claim: false, status: "PUBLISHING", x });
    expect(await publishApproved(w.deps, "hi")).toBe("published");
    expect(w.posts()).toHaveLength(0);
    expect(w.log.some((l) => l.startsWith("succeeded:7:"))).toBe(true);
  });

  it("publish-once: after a worker stopped mid-publish with no sign of the post, it asks a person and never re-posts", async () => {
    const x: Fetch = async () => new Response(JSON.stringify({ data: [] }), { status: 200 });
    const w = world({ claim: false, status: "PUBLISHING", x });
    expect(await publishApproved(w.deps, "hi")).toBe("unknown");
    expect(w.posts()).toHaveLength(0);
    expect(w.log).toContain("unknown");
  });

  it("an unknown outcome earlier stays unknown and never retries by itself", async () => {
    const w = world({ claim: false, status: "PUBLISH_UNKNOWN" });
    expect(await publishApproved(w.deps, "hi")).toBe("unknown");
    expect(w.calls).toHaveLength(0);
  });

  it("a timeout after posting: finds the post among recent ones and reports it published", async () => {
    let first = true;
    const x: Fetch = async (url) => {
      if (first && url.endsWith("/2/tweets")) {
        first = false;
        throw new Error("timeout");
      }
      return new Response(
        JSON.stringify({ data: [{ id: "55", text: "hi", created_at: "2026-12-18T10:00:01Z" }] }),
        { status: 200 },
      );
    };
    const w = world({ x });
    expect(await publishApproved(w.deps, "hi")).toBe("published");
    expect(w.posts()).toHaveLength(1);
    expect(w.log.some((l) => l.startsWith("succeeded:55:"))).toBe(true);
  });

  it("a server error with no post found is PUBLISH_UNKNOWN, not a retry", async () => {
    const x: Fetch = async (url) =>
      url.endsWith("/2/tweets")
        ? new Response("{}", { status: 503 })
        : new Response(JSON.stringify({ data: [] }), { status: 200 });
    const w = world({ x });
    expect(await publishApproved(w.deps, "hi")).toBe("unknown");
    expect(w.posts()).toHaveLength(1);
    expect(w.log).toContain("unknown");
    expect(w.log.some((l) => l.startsWith("fail:"))).toBe(false);
  });

  it("an expired token marks the connection as errored and keeps the draft for a retry", async () => {
    const w = world({ x: async () => new Response("{}", { status: 401 }) });
    expect(await publishApproved(w.deps, "hi")).toBe("failed");
    expect(w.log.some((l) => l.startsWith("xError:"))).toBe(true);
    expect(w.log).toContain("fail:X_REJECTED_AUTH");
  });

  it("other refusals fail safely without marking the connection as broken", async () => {
    const w = world({
      x: async () => new Response(JSON.stringify({ detail: "duplicate content" }), { status: 403 }),
    });
    expect(await publishApproved(w.deps, "hi")).toBe("failed");
    expect(w.log).toContain("fail:X_REJECTED_DUPLICATE");
    expect(w.log.some((l) => l.startsWith("xError:"))).toBe(false);
  });

  it("refreshes a token that is about to expire, saves the new pair, then posts", async () => {
    const x: Fetch = async (url) =>
      url.includes("oauth2/token")
        ? new Response(
            JSON.stringify({ access_token: "new", refresh_token: "new-ref", expires_in: 7200 }),
            { status: 200 },
          )
        : new Response(JSON.stringify({ data: { id: "1" } }), { status: 201 });
    const w = world({ tokens: tokens({ expires_at: NOW + 60_000 }), x });
    expect(await publishApproved(w.deps, "hi")).toBe("published");
    expect(w.log.indexOf("saveTokens")).toBeLessThan(
      w.log.findIndex((l) => l.startsWith("succeeded")),
    );
    expect(w.posts()[0]!.url).toBe("https://x.test/2/tweets");
  });

  it("a failed refresh means nothing is posted and X must be reconnected", async () => {
    const x: Fetch = async () => new Response("{}", { status: 400 });
    const w = world({ tokens: tokens({ expires_at: NOW + 60_000 }), x });
    expect(await publishApproved(w.deps, "hi")).toBe("failed");
    expect(w.posts()).toHaveLength(0);
    expect(w.log).toContain("fail:X_AUTH_EXPIRED");
  });
});
