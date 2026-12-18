export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export type Mail = {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  /** The same key never sends twice, so a repeated attempt cannot double-send. */
  idempotencyKey: string;
};

export type MailOutcome = { ok: true; id: string } | { ok: false; message: string };

/** Sends one email through Resend. Never throws; the reason for a refusal is short and safe to show. */
export async function sendEmail(
  f: Fetch,
  m: Mail,
  base = "https://api.resend.com",
): Promise<MailOutcome> {
  let res: Response;
  try {
    res = await f(`${base}/emails`, {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${m.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": m.idempotencyKey,
      },
      body: JSON.stringify({
        from: m.from,
        to: [m.to],
        subject: m.subject,
        text: m.text,
        html: m.html,
      }),
    });
  } catch {
    return { ok: false, message: "The email service did not answer. It will not be retried." };
  }
  const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
  if (res.ok && typeof body?.id === "string") return { ok: true, id: body.id };
  if (res.status === 401)
    return { ok: false, message: "The email service rejected the API key. Check RESEND_API_KEY." };
  const why =
    typeof body?.message === "string" && body.message.length <= 200
      ? ` ${body.message.replace(/[^\x20-\x7e]/g, "")}`
      : "";
  return {
    ok: false,
    message: `The email service refused the message (HTTP ${res.status}).${why}`,
  };
}
