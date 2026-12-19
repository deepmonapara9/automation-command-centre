"use client";

import Link from "next/link";
import { ExportMenu } from "@/components/export-menu";
import { toCsv, toJson } from "@/lib/export";
import { PostResults } from "./post-results";
import { SpendBanner, SpendMeter, useSpend } from "@/features/spending/spending";
import { useState } from "react";
import type { AnalyticsPeriod } from "@acc/contracts";
import { Async, Card, CardHeader, DemoBadge, EmptyState, PageHeader } from "@/components/ui";
import { useQuery } from "@/hooks/use-query";
import { isDemo } from "@/lib/supabase/config";
import { cn } from "@/lib/cn";
import { duration, num, pct, usd } from "@/lib/format";

const PERIODS: AnalyticsPeriod[] = [7, 30, 90];

export function AnalyticsScreen() {
  const [days, setDays] = useState<AnalyticsPeriod>(7);
  const q = useQuery((r) => r.analytics.get(days), [days]);
  const spend = useSpend().data;
  const d = q.data;
  const max = Math.max(1, ...(d?.daily.map((x) => x.runs) ?? [1]));

  return (
    <>
      <PageHeader
        title="Analytics"
        description="Reliability, duration, usage and cost."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu
              count={d?.perAutomation.length ?? 0}
              files={[
                {
                  label: "Per automation (CSV)",
                  filename: `analytics-${days}-days-{date}.csv`,
                  mime: "text/csv",
                  build: () =>
                    toCsv(
                      [
                        "Automation",
                        "Runs",
                        "Success rate",
                        "Median duration (ms)",
                        "Tokens",
                        "AI cost (USD)",
                        "X cost (USD)",
                      ],
                      (d?.perAutomation ?? []).map((a) => [
                        a.name,
                        a.runs,
                        a.successRate,
                        a.medianDurationMs,
                        a.tokens,
                        a.aiCostUsd,
                        a.xApiCostUsd,
                      ]),
                    ),
                },
                {
                  label: "Runs per day (CSV)",
                  filename: `runs-per-day-${days}-days-{date}.csv`,
                  mime: "text/csv",
                  build: () =>
                    toCsv(
                      ["Date", "Runs", "Failed"],
                      (d?.daily ?? []).map((x) => [x.date, x.runs, x.failed]),
                    ),
                },
                {
                  label: "Everything (JSON)",
                  filename: `analytics-${days}-days-{date}.json`,
                  mime: "application/json",
                  build: () => toJson(d),
                },
              ]}
            />
            <div
              role="group"
              aria-label="Period"
              className="flex rounded-lg border border-line bg-surface p-0.5"
            >
              {PERIODS.map((p) => (
                <button
                  key={p}
                  aria-pressed={days === p}
                  onClick={() => setDays(p)}
                  className={cn(
                    "min-h-9 rounded-md px-3 text-sm",
                    days === p ? "bg-raised font-medium" : "text-muted hover:text-fg",
                  )}
                >
                  {p} days
                </button>
              ))}
            </div>
          </div>
        }
      />
      {isDemo && (
        <p className="mb-4 flex items-center gap-2 text-xs text-muted">
          <DemoBadge /> Figures are computed from simulated runs.
        </p>
      )}
      <SpendBanner />
      <Async query={q} rows={8}>
        {d && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ["Runs", num(d.runs)],
                ["Success rate", pct(d.successRate)],
                ["Median duration", duration(d.medianDurationMs)],
                ["Total cost", usd(d.aiCostUsd + d.xApiCostUsd)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-xs font-medium text-muted">{k}</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{v}</p>
                </div>
              ))}
            </div>

            {spend && (
              <Card>
                <CardHeader
                  title="Spending this month"
                  action={
                    <Link href="/settings" className="text-xs text-accent hover:underline">
                      {spend.limitUsd === null ? "Set a limit" : "Change limit"}
                    </Link>
                  }
                />
                <div className="p-4">
                  <SpendMeter s={spend} />
                </div>
              </Card>
            )}

            <Card>
              <CardHeader title="Runs per day" />
              {d.runs === 0 ? (
                <EmptyState title="No runs in this period" />
              ) : (
                <div className="p-4">
                  <div
                    role="img"
                    aria-label={`Runs per day over ${days} days. ${d.runs} runs in total, ${d.daily.reduce((n, x) => n + x.failed, 0)} failed.`}
                    className="flex h-32 items-end gap-0.5"
                  >
                    {d.daily.map((x) => (
                      <div
                        key={x.date}
                        title={`${x.date}: ${x.runs} runs, ${x.failed} failed`}
                        className="flex h-full flex-1 flex-col justify-end"
                      >
                        <div
                          className={cn("w-full rounded-sm", x.failed ? "bg-danger" : "bg-accent")}
                          style={{ height: `${(x.runs / max) * 100}%`, minHeight: x.runs ? 3 : 0 }}
                        />
                      </div>
                    ))}
                  </div>
                  <p className="mt-2 flex gap-4 text-xs text-muted">
                    <span className="flex items-center gap-1.5">
                      <span aria-hidden className="size-2 rounded-sm bg-accent" /> Days with runs
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span aria-hidden className="size-2 rounded-sm bg-danger" /> Days with a
                      failure
                    </span>
                  </p>
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Usage and cost per automation" />
              {d.perAutomation.length === 0 ? (
                <EmptyState
                  title="Nothing to show"
                  description="No automation ran in this period."
                />
              ) : (
                <>
                  <ul className="divide-y divide-line md:hidden">
                    {d.perAutomation.map((a) => (
                      <li key={a.automationId} className="space-y-2 p-4">
                        <p className="text-base font-semibold">{a.name}</p>
                        <dl className="grid grid-cols-3 gap-2 text-sm">
                          {(
                            [
                              ["Runs", num(a.runs)],
                              ["Success", pct(a.successRate)],
                              ["Median", duration(a.medianDurationMs)],
                              ["Tokens", num(a.tokens)],
                              ["AI cost", usd(a.aiCostUsd)],
                              ["X cost", usd(a.xApiCostUsd)],
                            ] as [string, string][]
                          ).map(([k, v]) => (
                            <div key={k}>
                              <dt className="text-xs text-subtle">{k}</dt>
                              <dd className="font-mono tabular-nums">{v}</dd>
                            </div>
                          ))}
                        </dl>
                      </li>
                    ))}
                  </ul>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead>
                        <tr className="border-b border-line text-left text-xs text-muted">
                          <th scope="col" className="px-4 py-2 font-medium">
                            Automation
                          </th>
                          <th scope="col" className="px-2 py-2 text-right font-medium">
                            Runs
                          </th>
                          <th scope="col" className="px-2 py-2 text-right font-medium">
                            Success
                          </th>
                          <th scope="col" className="px-2 py-2 text-right font-medium">
                            Median
                          </th>
                          <th scope="col" className="px-2 py-2 text-right font-medium">
                            Tokens
                          </th>
                          <th scope="col" className="px-2 py-2 text-right font-medium">
                            AI cost
                          </th>
                          <th scope="col" className="px-4 py-2 text-right font-medium">
                            X API cost
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line font-mono text-xs tabular-nums">
                        {d.perAutomation.map((a) => (
                          <tr key={a.automationId}>
                            <th
                              scope="row"
                              className="px-4 py-2.5 text-left font-sans text-sm font-normal"
                            >
                              {a.name}
                            </th>
                            <td className="px-2 text-right">{a.runs}</td>
                            <td className="px-2 text-right">{pct(a.successRate)}</td>
                            <td className="px-2 text-right">{duration(a.medianDurationMs)}</td>
                            <td className="px-2 text-right">{num(a.tokens)}</td>
                            <td className="px-2 text-right">{usd(a.aiCostUsd)}</td>
                            <td className="px-4 text-right">{usd(a.xApiCostUsd)}</td>
                          </tr>
                        ))}
                        <tr className="bg-raised/40 font-semibold">
                          <th scope="row" className="px-4 py-2.5 text-left font-sans text-sm">
                            Total
                          </th>
                          <td className="px-2 text-right">{d.runs}</td>
                          <td className="px-2 text-right">{pct(d.successRate)}</td>
                          <td className="px-2 text-right">{duration(d.medianDurationMs)}</td>
                          <td className="px-2 text-right">{num(d.tokens)}</td>
                          <td className="px-2 text-right">{usd(d.aiCostUsd)}</td>
                          <td className="px-4 text-right">{usd(d.xApiCostUsd)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </Card>

            <PostResults />
          </div>
        )}
      </Async>
    </>
  );
}
