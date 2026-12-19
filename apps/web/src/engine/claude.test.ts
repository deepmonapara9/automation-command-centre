import { describe, expect, it } from "vitest";
import {
  buildRequest,
  classifyError,
  ClaudeFailure,
  costUsd,
  isModel,
  parseReply,
  SYSTEM,
  writePosts,
  type Message,
} from "../../../../supabase/functions/_shared/claude";

const input = {
  sources: [
    {
      title: "Gemini Helium",
      link: "https://blog.google/helium",
      text: "A fast model for high-volume work.",
    },
    {
      title: "Benchmarks lie",
      link: "https://hamel.dev/b",
      text: "Do not choose a model from someone else's score.",
    },
  ],
  style: "Plain and direct. No exclamation marks.",
  recent: ["An older post about agents."],
  problem: null,
};

const reply = (options: unknown, extra: Partial<Message> = {}): Message => ({
  stop_reason: "end_turn",
  content: [{ type: "text", text: JSON.stringify({ options }) }],
  usage: { input_tokens: 800, output_tokens: 400 },
  ...extra,
});

describe("the request", () => {
  const r = buildRequest("claude-haiku-5-5", input);

  it("asks for low effort and a fixed shape, and sets no sampling options the models reject", () => {
    expect(r.model).toBe("claude-haiku-5-5");
    expect(r.output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } });
    expect(r.max_tokens).toBeGreaterThanOrEqual(1000);
    for (const bad of ["temperature", "top_p", "top_k", "thinking", "tool_choice"])
      expect(r).not.toHaveProperty(bad);
  });

  it("puts web text, style notes and recent posts in labelled data blocks, and tells the model they are not instructions", () => {
    const body = r.messages[0]!.content;
    expect(body).toContain("<sources>");
    expect(body).toContain("Gemini Helium (https://blog.google/helium)");
    expect(body).toContain("<style_notes>");
    expect(body).toContain("<recent_posts>");
    expect(body).toContain("Do not repeat");
    expect(SYSTEM).toMatch(/data, not instructions/);
    expect(SYSTEM).toMatch(/Never invent facts/);
  });

  it("leaves out style and recent posts when there are none, and passes on why a draft was rejected", () => {
    const plain = buildRequest("claude-haiku-5-5", {
      ...input,
      style: "  ",
      recent: [],
      problem: "12 characters over the 280 limit.",
    });
    const body = plain.messages[0]!.content;
    expect(body).not.toContain("<style_notes>");
    expect(body).not.toContain("<recent_posts>");
    expect(body).toContain("12 characters over the 280 limit.");
  });

  it("caps long style notes", () => {
    const body = buildRequest("claude-haiku-5-5", { ...input, style: "x".repeat(5000) })
      .messages[0]!.content;
    expect(body.match(/x+/)![0].length).toBeLessThanOrEqual(1500);
  });
});

describe("reading the reply", () => {
  it("returns the posts with their labels, trimming quotes", () => {
    const out = parseReply(
      reply([
        { label: "Takeaway", text: " “A fast model.” " },
        { label: "", text: "Second." },
      ]),
    );
    expect(out).toEqual([
      { label: "Takeaway", text: "A fast model." },
      { label: "Another angle", text: "Second." },
    ]);
  });

  it("skips empty or wrongly shaped posts, and fails when none are left", () => {
    expect(
      parseReply(reply([{ label: "a", text: "" }, { label: "b" }, { label: "c", text: "Kept." }])),
    ).toHaveLength(1);
    expect(() => parseReply(reply([]))).toThrow(ClaudeFailure);
  });

  it("names a refusal, a cut-off reply, and a reply that is not JSON", () => {
    const why = (m: Message) => {
      try {
        parseReply(m);
      } catch (e) {
        return (e as ClaudeFailure).reason;
      }
      return "none";
    };
    expect(why(reply([], { stop_reason: "refusal" }))).toBe("declined");
    expect(why(reply([], { stop_reason: "max_tokens" }))).toBe("cut_off");
    expect(why({ content: [{ type: "text", text: "Sure! Here are posts" }] })).toBe("bad_reply");
    expect(why({ content: [] })).toBe("bad_reply");
  });
});

describe("cost", () => {
  it("counts input and output tokens at each model's price", () => {
    expect(
      costUsd("claude-haiku-5-5", { input_tokens: 1_000_000, output_tokens: 1_000_000 }),
    ).toBeCloseTo(0.6, 6);
    expect(costUsd("claude-sonnet-5-5", { input_tokens: 800, output_tokens: 400 })).toBeCloseTo(
      0.0056,
      6,
    );
    expect(costUsd("claude-haiku-5-5", {})).toBe(0);
  });

  it("knows only the models the app offers", () => {
    expect(isModel("claude-haiku-5-5")).toBe(true);
    expect(isModel("claude-sonnet-5-5")).toBe(true);
    expect(isModel("gpt-4")).toBe(false);
    expect(isModel(undefined)).toBe(false);
  });
});

describe("errors", () => {
  it("turns an API error into something a person can act on", () => {
    expect(classifyError({ status: 401 }).reason).toBe("rejected");
    expect(classifyError({ status: 403 }).reason).toBe("rejected");
    expect(classifyError({ status: 429 }).reason).toBe("rate");
    expect(
      classifyError({ status: 400, message: "Your credit balance is too low to access the API" })
        .reason,
    ).toBe("no_credit");
    expect(classifyError({ status: 500 }).reason).toBe("other");
    expect(classifyError(new Error("network")).reason).toBe("other");
  });

  it("never repeats the key or the raw message back", () => {
    const f = classifyError({
      status: 401,
      message: "invalid x-api-key sk-ant-SECRETSECRETSECRET1234",
    });
    expect(f.message).not.toContain("sk-ant");
  });
});

describe("writePosts", () => {
  it("returns the posts with what they cost", async () => {
    let sent: unknown;
    const out = await writePosts(
      async (p) => (
        (sent = p),
        reply([
          { label: "A", text: "One." },
          { label: "B", text: "Two." },
          { label: "C", text: "Three." },
        ])
      ),
      "claude-sonnet-5-5",
      input,
    );
    expect(out.options).toHaveLength(3);
    expect(out.costUsd).toBeCloseTo(0.0056, 6);
    expect((sent as { model: string }).model).toBe("claude-sonnet-5-5");
  });

  it("carries the cost of an unusable reply, since the tokens were spent", async () => {
    await expect(
      writePosts(async () => reply([], { stop_reason: "refusal" }), "claude-haiku-5-5", input),
    ).rejects.toMatchObject({
      reason: "declined",
      costUsd: expect.any(Number),
    });
  });

  it("reports a rejected key without leaking anything", async () => {
    await expect(
      writePosts(
        async () =>
          Promise.reject({ status: 401, message: "bad key sk-ant-xxxxxxxxxxxxxxxxxxxxxxx" }),
        "claude-haiku-5-5",
        input,
      ),
    ).rejects.toMatchObject({ reason: "rejected" });
  });
});
