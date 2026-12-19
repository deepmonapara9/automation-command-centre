"use client";

import { useState } from "react";
import type { UserSettings } from "@acc/contracts";
import { Sparkles } from "lucide-react";
import { Button, Card, CardHeader, Field, Input } from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";

const MODELS = [
  {
    id: "claude-haiku-5-5",
    name: "Haiku 5.5",
    note: "Fastest and cheapest: about $0.03 a month for a post every weekday.",
  },
  {
    id: "claude-sonnet-5-5",
    name: "Sonnet 5.5",
    note: "Better writing: about $0.35 a month for a post every weekday.",
  },
] as const;

/** Claude writes the drafts. Without a key the app uses its plain template instead. */
export function ClaudeCard({ settings }: { settings: UserSettings }) {
  const q = useQuery((r) => r.ai.status(), []);
  const toast = useToast();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [style, setStyle] = useState(settings.writingStyle ?? "");
  const connected = q.data?.connected ?? false;

  const test = async () => {
    setBusy(true);
    const r = await repos.ai.test();
    setBusy(false);
    r.ok ? toast.success("Claude answered. Drafting is ready.") : setProblem(r.message);
    return r.ok;
  };

  return (
    <Card aria-labelledby="claude-h">
      <CardHeader id="claude-h" title="Write drafts with Claude" />
      <div className="space-y-4 p-4 text-sm">
        <p className="flex items-start gap-2 text-muted">
          <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0" />
          With a Claude API key, each daily run writes three real posts from the sources, in your
          style. You still approve every post. Without a key, the plain template is used.
        </p>

        {connected ? (
          <div className="space-y-3">
            <p className="font-medium text-success">
              Connected{q.data?.last4 ? ` (key ending ${q.data.last4})` : ""}.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy}
                onClick={async () => {
                  setProblem(null);
                  await test();
                }}
              >
                Test connection
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={async () => {
                  const r = await repos.ai.removeKey();
                  q.reload();
                  r.ok
                    ? toast.success("Key removed. Drafts use the template again.")
                    : toast.error(r.message);
                }}
              >
                Remove key
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setProblem(null);
              setBusy(true);
              const r = await repos.ai.saveKey(key.trim());
              setBusy(false);
              if (!r.ok) return setProblem(r.message);
              setKey("");
              q.reload();
              toast.success("Key saved.");
              await test();
            }}
          >
            <Field
              label="Anthropic API key"
              htmlFor="ai-key"
              hint="From the Anthropic Console, under API keys. It is stored on the server and never shown again."
            >
              <Input
                id="ai-key"
                type="password"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="sk-ant-…"
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="primary" disabled={busy || key.trim().length < 20}>
              Save and test key
            </Button>
          </form>
        )}

        {problem && (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-danger"
          >
            {problem}
          </p>
        )}

        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-muted">Model</legend>
          {MODELS.map((m) => (
            <label
              key={m.id}
              className="flex min-h-11 items-start gap-3 rounded-lg border border-line px-3 py-2 has-[:checked]:border-accent"
            >
              <input
                type="radio"
                name="ai-model"
                defaultChecked={settings.aiModel === m.id}
                onChange={async () => {
                  const r = await repos.settings.update({ aiModel: m.id });
                  r.ok ? toast.success(`Using ${m.name}.`) : toast.error(r.message);
                }}
                className="mt-1 accent-accent"
              />
              <span>
                {m.name}
                <span className="block text-xs text-subtle">{m.note}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await repos.settings.update({ writingStyle: style });
            r.ok ? toast.success("Style notes saved.") : toast.error(r.message);
          }}
        >
          <Field
            label="How your posts should sound"
            htmlFor="ai-style"
            hint="Optional. For example: plain and direct, a little dry humour, no exclamation marks, I build developer tools. Up to 1,500 characters."
          >
            <textarea
              id="ai-style"
              rows={4}
              maxLength={1500}
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface p-3 hover:border-subtle"
            />
          </Field>
          <Button type="submit" disabled={style.trim() === (settings.writingStyle ?? "")}>
            Save style notes
          </Button>
        </form>
      </div>
    </Card>
  );
}
