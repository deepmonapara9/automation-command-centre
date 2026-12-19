import { describe, expect, it } from "vitest";
import {
  approvalMessage,
  confirmMessage,
  parseCallback,
  startCode,
  tg,
} from "../../../../supabase/functions/_shared/telegram";

const ID = "3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e6f";

describe("callback data", () => {
  it("reads each button", () => {
    expect(parseCallback(`a:${ID}:3`)).toEqual({ kind: "a", id: ID, revision: 3 });
    expect(parseCallback(`y:${ID}:12`)).toEqual({ kind: "y", id: ID, revision: 12 });
    expect(parseCallback(`r:${ID}`)).toEqual({ kind: "r", id: ID, revision: null });
    expect(parseCallback(`x:${ID}:3`)).toEqual({ kind: "x", id: ID, revision: 3 });
  });

  it("refuses anything else, including an approval with no revision", () => {
    for (const bad of [
      null,
      5,
      "",
      "a:nope:1",
      `a:${ID}`,
      `y:${ID}`,
      `z:${ID}:1`,
      `a:${ID}:1;drop`,
      "a".repeat(80),
    ]) {
      expect(parseCallback(bad), String(bad)).toBeNull();
    }
  });

  it("keeps every button within Telegram's 64-byte limit", () => {
    const m = approvalMessage({
      id: ID,
      revision: 999999,
      text: "t",
      automation: "n",
      expiresAt: "2026-12-19T00:00:00Z",
    });
    for (const row of m.keyboard)
      for (const b of row)
        expect(new TextEncoder().encode(b.callback_data).length).toBeLessThanOrEqual(64);
    const c = confirmMessage({ id: ID, revision: 999999, text: "t" });
    for (const row of c.keyboard)
      for (const b of row)
        expect(new TextEncoder().encode(b.callback_data).length).toBeLessThanOrEqual(64);
  });
});

describe("messages", () => {
  it("shows the draft as plain text and says nothing posts until approved", () => {
    const m = approvalMessage({
      id: ID,
      revision: 2,
      text: "<b>Hello</b> *world*",
      automation: "Daily",
      expiresAt: "2026-12-19T09:00:00Z",
    });
    expect(m.text).toContain("<b>Hello</b> *world*");
    expect(m.text).toContain("Nothing is posted until you approve");
    expect(m.keyboard[0]!.map((b) => b.text)).toEqual(["Approve", "Reject"]);
  });

  it("makes posting a second, explicit tap, and says nothing is posted yet", () => {
    const c = confirmMessage({ id: ID, revision: 2, text: "Hello" });
    expect(c.text).toContain("Nothing is posted yet");
    expect(c.keyboard[0]!.map((b) => b.text)).toEqual(["Yes, post it", "Cancel"]);
    expect(c.keyboard[0]![0]!.callback_data.startsWith("y:")).toBe(true);
  });
});

describe("linking", () => {
  it("reads the code from /start and nothing else", () => {
    expect(startCode("/start 0a1b2c3d4e5f")).toBe("0a1b2c3d4e5f");
    expect(startCode("/start@my_bot 0A1B2C3D4E5F")).toBe("0a1b2c3d4e5f");
    for (const bad of ["/start", "hello", "/start 123", "/start 0a1b2c3d4e5f extra", undefined, 3])
      expect(startCode(bad)).toBeNull();
  });
});

describe("tg", () => {
  it("calls the bot method and reports success or the reason", async () => {
    let url = "";
    const ok = await tg(
      async (u) => ((url = u), new Response(JSON.stringify({ ok: true, result: { x: 1 } }))),
      "123:ABC",
      "sendMessage",
      { chat_id: 1 },
    );
    expect(ok).toEqual({ ok: true, result: { x: 1 }, description: undefined });
    expect(url).toBe("https://api.telegram.org/bot123:ABC/sendMessage");
    const bad = await tg(
      async () =>
        new Response(JSON.stringify({ ok: false, description: "chat not found" }), { status: 400 }),
      "t",
      "m",
      {},
    );
    expect(bad).toMatchObject({ ok: false, description: "chat not found" });
    expect(
      (
        await tg(
          async () => {
            throw new Error("x");
          },
          "t",
          "m",
          {},
        )
      ).ok,
    ).toBe(false);
  });
});
