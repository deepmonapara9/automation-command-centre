"use client";

import { useState } from "react";
import type { Plan } from "@acc/contracts";
import { Button, Card, CardHeader, Field, Input } from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";

/** The research step's topics and feeds, from a plan. Null when the plan researches nothing editable. */
export function researchOf(plan: Plan): { topics: string[]; feeds: string[] } | null {
  const step = plan.steps.find((s) => s.type === "research.web" && s.config?.mode !== "links");
  if (!step) return null;
  const topics = step.config?.topics;
  const feeds = step.config?.feeds;
  return {
    topics: Array.isArray(topics) ? topics.filter((t): t is string => typeof t === "string") : [],
    feeds: Array.isArray(feeds) ? feeds.filter((f): f is string => typeof f === "string") : [],
  };
}

/** What an automation looks at: topics and news feeds. A change applies from the next run. */
export function ResearchSettings({ automationId, plan }: { automationId: string; plan: Plan }) {
  const current = researchOf(plan);
  const toast = useToast();
  const [topics, setTopics] = useState((current?.topics ?? []).join(", "));
  const [feeds, setFeeds] = useState((current?.feeds ?? []).join("\n"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!current) return null;

  const topicList = topics
    .split(/[,\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
  const feedList = feeds
    .split("\n")
    .map((f) => f.trim())
    .filter(Boolean);
  const dirty =
    topicList.join("|") !== current.topics.join("|") ||
    feedList.join("|") !== current.feeds.join("|");

  return (
    <Card aria-labelledby="research-h">
      <CardHeader id="research-h" title="What it researches" />
      <form
        className="space-y-4 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const r = await repos.automations.updateSettings(automationId, {
            topics: topicList,
            feeds: feedList,
          });
          setBusy(false);
          if (r.ok) toast.success("Saved. It applies from the next run.");
          else setError(r.message);
        }}
      >
        <Field
          label="Topics"
          htmlFor="res-topics"
          hint="Separate with commas. A story is only used if it mentions one of these. Up to 8."
        >
          <Input id="res-topics" value={topics} onChange={(e) => setTopics(e.target.value)} />
        </Field>
        <Field
          label="News feeds"
          htmlFor="res-feeds"
          hint="One address per line, starting with https://. Leave empty to use the built-in feeds. Up to 8."
          error={error}
        >
          <textarea
            id="res-feeds"
            rows={4}
            value={feeds}
            onChange={(e) => setFeeds(e.target.value)}
            placeholder="https://example.com/feed.xml"
            className="w-full rounded-lg border border-line bg-surface p-3 font-mono text-xs hover:border-subtle"
          />
        </Field>
        <Button type="submit" variant="primary" disabled={!dirty || busy}>
          Save
        </Button>
      </form>
    </Card>
  );
}

/** Sites banned or liked, from any automation. They apply everywhere. */
export function SourceLists() {
  const q = useQuery((r) => r.sources.list(), []);
  const toast = useToast();
  const [host, setHost] = useState("");
  const list = q.data ?? [];
  const set = async (h: string, kind: "blocked" | "preferred" | null) => {
    const r = await repos.sources.set(h, kind);
    if (r.ok) {
      q.reload();
      return true;
    }
    toast.error(r.message);
    return false;
  };
  const group = (kind: "blocked" | "preferred", title: string, empty: string) => (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted">{title}</p>
      {list.filter((s) => s.kind === kind).length === 0 ? (
        <p className="text-sm text-subtle">{empty}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {list
            .filter((s) => s.kind === kind)
            .map((s) => (
              <li
                key={s.host}
                className="flex items-center gap-1 rounded-full border border-line bg-raised py-1 pl-3 pr-1 text-sm"
              >
                {s.host}
                <button
                  type="button"
                  aria-label={`Remove ${s.host}`}
                  onClick={() => void set(s.host, null)}
                  className="grid size-7 place-items-center rounded-full text-muted hover:bg-line hover:text-fg"
                >
                  ×
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
  return (
    <Card aria-labelledby="sources-h">
      <CardHeader id="sources-h" title="Sites you have marked" />
      <div className="space-y-4 p-4">
        {group("blocked", "Never used", "None. Use “Never use this site” under a draft's sources.")}
        {group("preferred", "Liked, ranked a little higher", "None.")}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (host.trim() && (await set(host, "blocked"))) setHost("");
          }}
        >
          <label htmlFor="block-host" className="sr-only">
            Site to never use
          </label>
          <Input
            id="block-host"
            className="min-w-0 flex-1"
            placeholder="example.com"
            value={host}
            onChange={(e) => setHost(e.target.value)}
          />
          <Button type="submit" disabled={!host.trim()}>
            Never use this site
          </Button>
        </form>
      </div>
    </Card>
  );
}
