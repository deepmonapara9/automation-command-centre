export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export type Metrics = {
  likes: number;
  reposts: number;
  replies: number;
  quotes: number;
  impressions: number;
};

export type MetricsOutcome =
  | { ok: true; metrics: Metrics }
  | { ok: false; reason: "auth" | "credits" | "gone" | "rate" | "other"; message: string };

/** What X reports for one published post: likes, reposts, replies, quotes and views. */
export async function fetchPostMetrics(
  f: Fetch,
  base: string,
  token: string,
  postId: string,
): Promise<MetricsOutcome> {
  if (!/^\d{1,25}$/.test(postId))
    return { ok: false, reason: "other", message: "The post has no valid id." };
  let res: Response;
  try {
    res = await f(`${base}/2/tweets/${postId}?tweet.fields=public_metrics`, {
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    return { ok: false, reason: "other", message: "X did not answer." };
  }
  if (res.status === 401)
    return { ok: false, reason: "auth", message: "X rejected the access token." };
  if (res.status === 402)
    return { ok: false, reason: "credits", message: "No X credits to read results." };
  if (res.status === 404)
    return { ok: false, reason: "gone", message: "The post was not found on X." };
  if (res.status === 429)
    return { ok: false, reason: "rate", message: "X is rate limiting reads." };
  if (!res.ok)
    return {
      ok: false,
      reason: "other",
      message: `X would not show results (HTTP ${res.status}).`,
    };
  const body = (await res.json().catch(() => null)) as {
    data?: { public_metrics?: Record<string, number> };
  } | null;
  const m = body?.data?.public_metrics;
  if (!m) return { ok: false, reason: "other", message: "X sent no numbers for this post." };
  const n = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  return {
    ok: true,
    metrics: {
      likes: n(m.like_count),
      reposts: n(m.retweet_count),
      replies: n(m.reply_count),
      quotes: n(m.quote_count),
      impressions: n(m.impression_count),
    },
  };
}
