import type { AnalyticsData, AnalyticsPeriod, Run } from "@acc/contracts";

const DAY = 86_400_000;

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

const finished = (r: Run) => r.status === "COMPLETED" || r.status === "FAILED";

function successRate(runs: Run[]): number {
  const f = runs.filter(finished);
  return f.length ? f.filter((r) => r.status === "COMPLETED").length / f.length : 1;
}

const round = (n: number) => Number(n.toFixed(3));

/**
 * Reliability, duration, usage and cost from runs. xCostByRun is the X API cost per run
 * (recorded when a post is created), kept apart from AI cost.
 */
export function buildAnalytics(
  days: AnalyticsPeriod,
  allRuns: Run[],
  xCostByRun: Record<string, number>,
  now: Date,
): AnalyticsData {
  const since = now.getTime() - days * DAY;
  const runs = allRuns.filter((r) => new Date(r.createdAt).getTime() >= since);
  const xCost = (rs: Run[]) => round(rs.reduce((n, r) => n + (xCostByRun[r.id] ?? 0), 0));
  const aiCost = (rs: Run[]) => round(rs.reduce((n, r) => n + r.costUsd, 0));

  const daily: AnalyticsData["daily"] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(now.getTime() - i * DAY).toISOString().slice(0, 10);
    const dr = runs.filter((r) => r.createdAt.slice(0, 10) === day);
    daily.push({
      date: day,
      runs: dr.length,
      failed: dr.filter((r) => r.status === "FAILED").length,
    });
  }

  const ids = [...new Set(runs.map((r) => r.automationId))];
  return {
    days,
    runs: runs.length,
    successRate: successRate(runs),
    medianDurationMs: median(runs.filter(finished).map((r) => r.durationMs ?? 0)),
    tokens: runs.reduce((n, r) => n + r.tokens, 0),
    aiCostUsd: aiCost(runs),
    xApiCostUsd: xCost(runs),
    daily,
    perAutomation: ids.map((id) => {
      const xs = runs.filter((r) => r.automationId === id);
      return {
        automationId: id,
        name: xs[0]!.automationName,
        runs: xs.length,
        successRate: successRate(xs),
        medianDurationMs: median(xs.filter((r) => r.durationMs != null).map((r) => r.durationMs!)),
        tokens: xs.reduce((n, r) => n + r.tokens, 0),
        aiCostUsd: aiCost(xs),
        xApiCostUsd: xCost(xs),
      };
    }),
  };
}

/** yyyy-mm-dd of a moment in a time zone, for "today" in the user's own day. */
export function localDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(date);
}
