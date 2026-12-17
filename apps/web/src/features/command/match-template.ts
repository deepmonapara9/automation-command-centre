import type { AutomationTemplate } from "@acc/contracts";

const KEYWORDS: Record<string, string[]> = {
  "tpl-x-publisher": ["x", "twitter", "post", "tweet", "publish", "social"],
  "tpl-weekly-digest": [
    "digest",
    "summary",
    "summarise",
    "summarize",
    "weekly",
    "research",
    "news",
  ],
  "tpl-link-check": ["link", "links", "check", "broken", "health", "docs"],
};

/** Picks the template whose keywords best match an instruction. */
export function matchTemplate(
  instruction: string,
  templates: AutomationTemplate[],
): AutomationTemplate | null {
  const words = new Set(
    instruction
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
  );
  let best: { t: AutomationTemplate; score: number } | null = null;
  for (const t of templates) {
    const score = (KEYWORDS[t.id] ?? []).filter((k) => words.has(k)).length;
    if (!best || score > best.score) best = { t, score };
  }
  return best?.t ?? templates[0] ?? null;
}
