import { describe, expect, it } from "vitest";
import { fetchPostMetrics } from "../../../../supabase/functions/_shared/xmetrics";

const reply = (status: number, body: unknown) => async () =>
  new Response(JSON.stringify(body), { status });

describe("fetchPostMetrics", () => {
  it("reads likes, reposts, replies, quotes and views", async () => {
    let url = "";
    const out = await fetchPostMetrics(
      async (u) => {
        url = u;
        return new Response(
          JSON.stringify({
            data: {
              id: "1",
              public_metrics: {
                like_count: 7,
                retweet_count: 2,
                reply_count: 1,
                quote_count: 0,
                impression_count: 340,
              },
            },
          }),
          { status: 200 },
        );
      },
      "https://api.x.com",
      "tok",
      "2134050832719208875",
    );
    expect(out).toEqual({
      ok: true,
      metrics: { likes: 7, reposts: 2, replies: 1, quotes: 0, impressions: 340 },
    });
    expect(url).toBe("https://api.x.com/2/tweets/2134050832719208875?tweet.fields=public_metrics");
  });

  it("treats missing numbers as zero, never as a failure", async () => {
    const out = await fetchPostMetrics(
      reply(200, { data: { public_metrics: { like_count: 3 } } }),
      "https://api.x.com",
      "t",
      "1",
    );
    expect(out).toEqual({
      ok: true,
      metrics: { likes: 3, reposts: 0, replies: 0, quotes: 0, impressions: 0 },
    });
  });

  it("names each kind of refusal", async () => {
    const get = (s: number) => fetchPostMetrics(reply(s, {}), "https://api.x.com", "t", "1");
    expect(await get(401)).toMatchObject({ ok: false, reason: "auth" });
    expect(await get(402)).toMatchObject({ ok: false, reason: "credits" });
    expect(await get(404)).toMatchObject({ ok: false, reason: "gone" });
    expect(await get(429)).toMatchObject({ ok: false, reason: "rate" });
    expect(await get(403)).toMatchObject({ ok: false, reason: "other" });
  });

  it("refuses an id that is not a number, so nothing odd reaches the address", async () => {
    let called = false;
    const out = await fetchPostMetrics(
      async () => ((called = true), new Response("{}")),
      "https://api.x.com",
      "t",
      "1/../../2/users/me",
    );
    expect(out.ok).toBe(false);
    expect(called).toBe(false);
  });

  it("does not throw when X is unreachable", async () => {
    const out = await fetchPostMetrics(
      async () => {
        throw new Error("down");
      },
      "https://api.x.com",
      "t",
      "1",
    );
    expect(out).toMatchObject({ ok: false, reason: "other" });
  });
});
