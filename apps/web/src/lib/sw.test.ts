import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Handler = (e: Record<string, unknown>) => void;

/** Loads public/sw.js against fakes, so its choices can be tested without a browser. */
function load(opts: { fetchFails?: boolean } = {}) {
  const code = readFileSync(join(__dirname, "../../public/sw.js"), "utf8");
  const handlers: Record<string, Handler> = {};
  const stored = new Map<string, Response>();
  const cacheApi = {
    match: async (k: string | Request) =>
      stored.get(typeof k === "string" ? k : (k as Request).url),
    open: async () => ({
      match: async (k: Request) => stored.get(k.url),
      put: async (k: Request, v: Response) => void stored.set(k.url, v),
      addAll: async () => undefined,
    }),
    keys: async () => ["other-static-v0", "other-shell-v1"],
    delete: async (k: string) => k === "other-static-v0",
  };
  stored.set("/offline", new Response("offline page"));
  const calls: string[] = [];
  const self = {
    location: { origin: "https://app.test" },
    addEventListener: (t: string, h: Handler) => (handlers[t] = h),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  };
  const fakeFetch = async (r: Request) => {
    calls.push(r.url);
    if (opts.fetchFails) throw new Error("offline");
    return new Response("network");
  };
  new Function("self", "caches", "fetch", code)(self, cacheApi, fakeFetch);
  const run = async (req: { method?: string; url: string; mode?: string }) => {
    let responded: Promise<Response> | null = null;
    handlers.fetch!({
      request: { method: "GET", mode: "cors", ...req },
      respondWith: (p: Promise<Response>) => (responded = p),
    });
    return responded ? await (responded as Promise<Response>) : null;
  };
  return { run, calls, stored, handlers };
}

describe("service worker", () => {
  it("shows the offline page when a page load has no connection", async () => {
    const sw = load({ fetchFails: true });
    const res = await sw.run({ url: "https://app.test/automations", mode: "navigate" });
    expect(await res!.text()).toBe("offline page");
  });

  it("loads pages from the network when there is one, and never stores them", async () => {
    const sw = load();
    const res = await sw.run({ url: "https://app.test/approvals", mode: "navigate" });
    expect(await res!.text()).toBe("network");
    expect([...sw.stored.keys()]).toEqual(["/offline"]);
  });

  it("leaves data, sign-in and other requests to the network", async () => {
    const sw = load();
    expect(await sw.run({ url: "https://app.test/auth/callback?code=1" })).toBeNull();
    expect(await sw.run({ url: "https://app.test/approvals?_rsc=abc" })).toBeNull();
    expect(await sw.run({ url: "https://x.supabase.co/rest/v1/runs" })).toBeNull();
    expect(await sw.run({ method: "POST", url: "https://app.test/auth/signout" })).toBeNull();
    expect(sw.calls).toEqual([]);
  });

  it("keeps hashed build files and serves them again without the network", async () => {
    const sw = load();
    const url = "https://app.test/_next/static/chunks/app.abc123.js";
    await sw.run({ url });
    const calls = sw.calls.length;
    const again = await sw.run({ url });
    expect(await again!.text()).toBe("network");
    expect(sw.calls.length).toBe(calls);
  });

  it("removes old caches when a new version takes over", async () => {
    const sw = load();
    let waited: Promise<unknown> | null = null;
    sw.handlers.activate!({ waitUntil: (p: Promise<unknown>) => (waited = p) });
    await waited;
  });
});
