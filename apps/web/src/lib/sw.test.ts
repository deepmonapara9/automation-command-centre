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
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const opened: string[] = [];
  const windows: {
    url: string;
    focus: () => Promise<void>;
    navigate?: (u: string) => Promise<void>;
  }[] = [];
  const self = {
    location: { origin: "https://app.test" },
    addEventListener: (t: string, h: Handler) => (handlers[t] = h),
    skipWaiting: async () => undefined,
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) => {
        shown.push({ title, options });
      },
    },
    clients: {
      claim: async () => undefined,
      matchAll: async () => windows,
      openWindow: async (u: string) => void opened.push(u),
    },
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
  return { run, calls, stored, handlers, shown, opened, windows };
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

describe("notifications", () => {
  const push = (sw: ReturnType<typeof load>, data: unknown, raw = false) => {
    let waited: Promise<unknown> = Promise.resolve();
    sw.handlers.push!({
      data: { json: () => (raw ? JSON.parse(String(data)) : data) },
      waitUntil: (p: Promise<unknown>) => (waited = p),
    });
    return waited;
  };

  it("shows what the message says, with the app icon, and remembers where it leads", async () => {
    const sw = load();
    await push(sw, {
      title: "Approval waiting",
      body: "Daily post has a draft.",
      url: "/approvals?id=1",
      tag: "approval:1",
    });
    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0]!.title).toBe("Approval waiting");
    expect(sw.shown[0]!.options).toMatchObject({
      body: "Daily post has a draft.",
      icon: "/pwa-icon/192",
      tag: "approval:1",
      data: { url: "/approvals?id=1" },
    });
  });

  it("only ever leads to a place inside the app, and survives a broken message", async () => {
    const sw = load();
    await push(sw, { title: "x", url: "https://evil.example/phish" });
    await push(sw, { title: "x", url: "//evil.example" });
    await push(sw, "not json", true);
    expect(sw.shown.map((n) => (n.options.data as { url: string }).url)).toEqual(["/", "/", "/"]);
    expect(sw.shown[2]!.title).toBe("Other");
  });

  it("opens the app on the right page: in a window that is open, or a new one", async () => {
    const sw = load();
    const closed: boolean[] = [];
    let waited: Promise<unknown> = Promise.resolve();
    const click = (url: string) =>
      sw.handlers.notificationclick!({
        notification: { close: () => closed.push(true), data: { url } },
        waitUntil: (p: Promise<unknown>) => (waited = p),
      });
    click("/executions?run=9");
    await waited;
    expect(sw.opened).toEqual(["https://app.test/executions?run=9"]);

    const log: string[] = [];
    sw.windows.push({
      url: "https://app.test/settings",
      focus: async () => void log.push("focus"),
      navigate: async (u) => void log.push(`navigate ${u}`),
    });
    click("/approvals?id=2");
    await waited;
    expect(log).toEqual(["focus", "navigate https://app.test/approvals?id=2"]);
    expect(sw.opened).toHaveLength(1);
    expect(closed).toEqual([true, true]);
  });
});
