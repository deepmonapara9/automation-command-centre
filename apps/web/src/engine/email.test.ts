import { describe, expect, it } from "vitest";
import { sendEmail, type Mail } from "../../../../supabase/functions/_shared/email";

const mail: Mail = {
  apiKey: "re_test",
  from: "Other <onboarding@resend.dev>",
  to: "me@example.com",
  subject: "Hi",
  text: "t",
  html: "<p>t</p>",
  idempotencyKey: "digest-run-1",
};
const reply = (status: number, body: unknown) => async () =>
  new Response(JSON.stringify(body), { status });

describe("sendEmail", () => {
  it("sends with the key, an idempotency key and the right body", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const out = await sendEmail(async (url, init) => {
      seen = { url, init: init! };
      return new Response(JSON.stringify({ id: "em_1" }), { status: 200 });
    }, mail);
    expect(out).toEqual({ ok: true, id: "em_1" });
    const h = seen!.init.headers as Record<string, string>;
    expect(seen!.url).toBe("https://api.resend.com/emails");
    expect(h.Authorization).toBe("Bearer re_test");
    expect(h["Idempotency-Key"]).toBe("digest-run-1");
    expect(JSON.parse(String(seen!.init.body))).toMatchObject({
      to: ["me@example.com"],
      subject: "Hi",
    });
  });

  it("explains a rejected key without echoing it", async () => {
    const out = await sendEmail(reply(401, { message: "API key is invalid" }), mail);
    expect(out.ok).toBe(false);
    expect(JSON.stringify(out)).not.toContain("re_test");
    expect(!out.ok && out.message).toMatch(/rejected the API key/);
  });

  it("reports a refusal with its status and the short reason", async () => {
    const out = await sendEmail(
      reply(403, { message: "You can only send testing emails to your own email address." }),
      mail,
    );
    expect(!out.ok && out.message).toContain("HTTP 403");
    expect(!out.ok && out.message).toContain("your own email address");
  });

  it("never throws when the service is unreachable", async () => {
    const out = await sendEmail(async () => {
      throw new Error("network");
    }, mail);
    expect(out.ok).toBe(false);
  });
});
