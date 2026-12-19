// Telegram, for approving drafts from a chat. Messages hold plain text only (no markup), so text
// taken from the web can never change how a message looks or what its buttons do.

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type Button = { text: string; callback_data: string };

export async function tg(
  f: Fetch,
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  try {
    const res = await f(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: unknown;
      description?: string;
    };
    return { ok: res.ok && json.ok === true, result: json.result, description: json.description };
  } catch {
    return { ok: false, description: "Telegram did not answer." };
  }
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** "a" asks to confirm, "y" confirms, "r" rejects, "x" cancels the confirmation. */
export type Action = { kind: "a" | "y" | "r" | "x"; id: string; revision: number | null };

export function parseCallback(data: unknown): Action | null {
  if (typeof data !== "string" || data.length > 64) return null;
  const m = new RegExp(`^([ayrx]):(${UUID})(?::(\\d{1,6}))?$`).exec(data);
  if (!m) return null;
  const kind = m[1] as Action["kind"];
  const revision = m[3] === undefined ? null : Number(m[3]);
  if ((kind === "a" || kind === "y") && revision === null) return null;
  return { kind, id: m[2]!, revision };
}

export function approvalMessage(a: {
  id: string;
  revision: number;
  text: string;
  automation: string;
  expiresAt: string;
}) {
  const when = new Date(a.expiresAt).toUTCString().replace(" GMT", " UTC");
  return {
    text: `Draft for “${a.automation}”\n\n${a.text}\n\nNothing is posted until you approve. Expires ${when}.`,
    keyboard: [
      [
        { text: "Approve", callback_data: `a:${a.id}:${a.revision}` },
        { text: "Reject", callback_data: `r:${a.id}` },
      ],
    ] as Button[][],
  };
}

export function confirmMessage(a: { id: string; revision: number; text: string }) {
  return {
    text: `Nothing is posted yet. Tap “Yes, post it” to publish this to X:\n\n${a.text}`,
    keyboard: [
      [
        { text: "Yes, post it", callback_data: `y:${a.id}:${a.revision}` },
        { text: "Cancel", callback_data: `x:${a.id}:${a.revision}` },
      ],
    ] as Button[][],
  };
}

export function startCode(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const m = /^\/start(?:@\w+)?\s+([0-9a-f]{12})\s*$/i.exec(text.trim());
  return m ? m[1]!.toLowerCase() : null;
}
