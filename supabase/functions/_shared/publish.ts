// Publishing one approved draft to X, so that a post can never go out twice.
// Pure: every effect is passed in, so tests run the whole protocol against fakes.
import {
  createPost,
  findRecentPost,
  needsRefresh,
  refreshTokens,
  type Config,
  type Fetch,
  type Tokens,
} from "./xapi.ts";

export type Stored = Tokens & { user_id: string; username: string };

export type Deps = {
  f: Fetch;
  cfg: Config;
  apiBase: string;
  now: () => number;
  /** Atomically moves APPROVED to PUBLISHING. Only one caller ever gets true. */
  claim: () => Promise<boolean>;
  draftStatus: () => Promise<string>;
  integrationStatus: () => Promise<string | null>;
  getTokens: () => Promise<Stored | null>;
  saveTokens: (t: Stored) => Promise<void>;
  markXError: (message: string) => Promise<void>;
  /** Certainly not posted: keep the approved draft and fail the run so it can be retried. */
  fail: (code: string, message: string) => Promise<void>;
  /** Cannot tell whether it posted: needs a person. */
  unknown: (message: string) => Promise<void>;
  succeeded: (postId: string, url: string, costUsd: number) => Promise<void>;
};

export type Outcome = "published" | "failed" | "unknown" | "busy";

const hasLink = (t: string) => /https?:\/\/\S+/.test(t);

export async function publishApproved(d: Deps, text: string): Promise<Outcome> {
  const started = d.now();
  const won = await d.claim();

  if (!won) {
    const status = await d.draftStatus();
    // The post is already live (a worker stopped after posting, before finishing the run).
    if (status === "PUBLISHED") return "published";
    if (status === "PUBLISH_UNKNOWN") {
      await d.unknown(
        "An earlier attempt could not confirm whether the post went out. Check the account before doing anything else.",
      );
      return "unknown";
    }
    // PUBLISHING while we hold the run means an earlier worker stopped part-way: the outcome is unclear.
    if (status === "PUBLISHING")
      return settleUnclear(d, text, started - 10 * 60_000, "A worker stopped while publishing.");
    return "busy";
  }

  const status = await d.integrationStatus();
  let tokens = status === "CONNECTED" ? await d.getTokens() : null;
  if (!tokens) {
    await d.fail(
      "X_NOT_CONNECTED",
      "X is not connected, so nothing was posted. Your approved draft is kept. Connect X, then retry.",
    );
    return "failed";
  }

  if (needsRefresh(tokens, started)) {
    try {
      const fresh = await refreshTokens(d.f, d.cfg, tokens.refresh_token, started);
      tokens = { ...fresh, user_id: tokens.user_id, username: tokens.username };
      await d.saveTokens(tokens);
    } catch {
      await d.markXError("X access expired. Reconnect X.");
      await d.fail(
        "X_AUTH_EXPIRED",
        "The X connection has expired, so nothing was posted. Your approved draft is kept. Reconnect X, then retry.",
      );
      return "failed";
    }
  }

  const out = await createPost(d.f, d.apiBase, tokens.access_token, text, tokens.username);
  if (out.kind === "posted") {
    await d.succeeded(out.id, out.url, hasLink(text) ? 0.2 : 0.015);
    return "published";
  }
  if (out.kind === "rejected") {
    if (out.reason === "auth") await d.markXError("X rejected the access token. Reconnect X.");
    await d.fail(
      `X_REJECTED_${out.reason.toUpperCase()}`,
      `${out.message} Nothing was posted. Your approved draft is kept.`,
    );
    return "failed";
  }
  return settleUnclear(d, text, started - 60_000, out.message, tokens);
}

/** Looks at the account's recent posts. If the text is there it went out; if not, a person must decide. */
async function settleUnclear(
  d: Deps,
  text: string,
  since: number,
  why: string,
  known?: Stored | null,
): Promise<Outcome> {
  const tokens = known ?? (await d.getTokens());
  const hit = tokens
    ? await findRecentPost(d.f, d.apiBase, tokens.access_token, tokens.user_id, text, since)
    : null;
  if (hit && tokens) {
    await d.succeeded(
      hit.id,
      `https://x.com/${tokens.username}/status/${hit.id}`,
      hasLink(text) ? 0.2 : 0.015,
    );
    return "published";
  }
  await d.unknown(
    `${why} The post was not found among the account's recent posts. Check the account on X, and do not retry until you know.`,
  );
  return "unknown";
}
