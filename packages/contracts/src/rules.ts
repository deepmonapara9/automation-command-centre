import type { Plan } from "./domain";

/** Registered step types. Each declares whether it acts outside the product. */
export const STEP_TYPES: Record<string, { external: boolean; approval: boolean }> = {
  "research.web": { external: false, approval: false },
  "sources.assess": { external: false, approval: false },
  "content.generate": { external: false, approval: false },
  "content.validate": { external: false, approval: false },
  "approval.request": { external: false, approval: true },
  "x.publish": { external: true, approval: false },
};

export const X_POST_LIMIT = 280;
/** X counts every link as 23 characters. */
export const X_LINK_LENGTH = 23;

export function xLength(text: string): number {
  return text.replace(/https?:\/\/\S+/g, "x".repeat(X_LINK_LENGTH)).length;
}

export function containsLink(text: string): boolean {
  return /https?:\/\/\S+/.test(text);
}

export type DraftProblem = { code: string; message: string };

const BANNED = ["guaranteed", "100% safe", "act now"];

export function validateDraft(text: string): DraftProblem[] {
  const problems: DraftProblem[] = [];
  const trimmed = text.trim();
  if (!trimmed) problems.push({ code: "EMPTY", message: "The post is empty." });
  const len = xLength(text);
  if (len > X_POST_LIMIT) {
    problems.push({
      code: "TOO_LONG",
      message: `${len - X_POST_LIMIT} characters over the ${X_POST_LIMIT} limit.`,
    });
  }
  const lower = text.toLowerCase();
  for (const word of BANNED) {
    if (lower.includes(word)) {
      problems.push({ code: "BANNED_WORD", message: `Contains the banned phrase “${word}”.` });
    }
  }
  return problems;
}

/** Cost of one X post, from the PRD: $0.015, or $0.20 when it contains a link. */
export function xPostCostUsd(text: string): number {
  return containsLink(text) ? 0.2 : 0.015;
}

/**
 * Validates a plan. A step that acts outside the product must follow an
 * approval step, whatever the planner proposed.
 */
export function validatePlan(plan: Plan): string[] {
  const errors: string[] = [];
  const byKey = new Map(plan.steps.map((s) => [s.key, s]));
  for (const step of plan.steps) {
    const def = STEP_TYPES[step.type];
    if (!def) {
      errors.push(`Step “${step.key}” uses an unregistered type “${step.type}”.`);
      continue;
    }
    for (const dep of step.needs ?? []) {
      if (!byKey.has(dep)) errors.push(`Step “${step.key}” needs unknown step “${dep}”.`);
    }
    if (def.external) {
      const seen = new Set<string>();
      const walk = (key: string) => {
        for (const d of byKey.get(key)?.needs ?? []) {
          if (!seen.has(d)) {
            seen.add(d);
            walk(d);
          }
        }
      };
      walk(step.key);
      const hasApproval = [...seen].some((k) => {
        const t = byKey.get(k)?.type;
        return t ? STEP_TYPES[t]?.approval : false;
      });
      if (!hasApproval) {
        errors.push(
          `Step “${step.key}” acts outside the product and must follow an approval step.`,
        );
      }
    }
  }
  return errors;
}

export type SpendState = "none" | "ok" | "warning" | "reached";

export type SpendStatus = {
  /** ISO time the current month began, in the person's time zone. */
  monthStart: string;
  spentUsd: number;
  limitUsd: number | null;
  state: SpendState;
};

/** "warning" from 80% of the limit; "reached" at or past it. A limit of 0 is reached at once. */
export function spendState(spentUsd: number, limitUsd: number | null): SpendState {
  if (limitUsd === null) return "none";
  if (spentUsd >= limitUsd) return "reached";
  return spentUsd >= limitUsd * 0.8 ? "warning" : "ok";
}
