"use client";

import { useState } from "react";
import Link from "next/link";
import type { SpendStatus } from "@acc/contracts";
import { AlertTriangle } from "lucide-react";
import { Button, Card, CardHeader, Field, Input } from "@/components/ui";
import { useToast } from "@/components/toast";
import { repos, useQuery } from "@/hooks/use-query";
import { cn } from "@/lib/cn";
import { usd } from "@/lib/format";

export function useSpend() {
  return useQuery((r) => r.analytics.spend(), []);
}

function monthName(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

/** A bar showing spend against the limit. The numbers are always written out beside it. */
export function SpendMeter({ s }: { s: SpendStatus }) {
  const share = s.limitUsd ? Math.min(1, s.spentUsd / s.limitUsd) : 0;
  return (
    <div>
      <p className="font-mono text-2xl font-semibold tabular-nums">
        {usd(s.spentUsd)}
        <span className="text-sm font-normal text-muted">
          {s.limitUsd === null ? " this month, no limit set" : ` of ${usd(s.limitUsd)}`}
        </span>
      </p>
      {s.limitUsd !== null && (
        <div
          role="meter"
          aria-label="Spent this month"
          aria-valuemin={0}
          aria-valuemax={s.limitUsd}
          aria-valuenow={Math.min(s.spentUsd, s.limitUsd)}
          className="mt-2 h-2 overflow-hidden rounded-full bg-raised"
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-300",
              s.state === "reached"
                ? "bg-danger"
                : s.state === "warning"
                  ? "bg-warning"
                  : "bg-accent",
            )}
            style={{ width: `${share * 100}%` }}
          />
        </div>
      )}
      <p className="mt-1.5 text-xs text-subtle">{monthName(s.monthStart)}, in your time zone.</p>
    </div>
  );
}

/** Shown on Overview and Analytics only when 80% of the limit is spent, or all of it. */
export function SpendBanner() {
  const q = useSpend();
  const s = q.data;
  if (!s || (s.state !== "warning" && s.state !== "reached")) return null;
  const reached = s.state === "reached";
  return (
    <div
      role={reached ? "alert" : "status"}
      className={cn(
        "mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border p-3 text-sm",
        reached ? "border-danger/40 bg-danger/10" : "border-warning/40 bg-warning/10",
      )}
    >
      <AlertTriangle
        aria-hidden
        className={cn("size-4", reached ? "text-danger" : "text-warning")}
      />
      <span className="font-medium">
        {reached
          ? "Monthly spending limit reached. Anything that costs money is paused."
          : "You have used 80% of your monthly spending limit."}
      </span>
      <span className="text-muted">
        {usd(s.spentUsd)} of {usd(s.limitUsd ?? 0)}.
      </span>
      <Link href="/settings" className="text-accent hover:underline">
        Change the limit
      </Link>
    </div>
  );
}

export function SpendingCard({ limitUsd }: { limitUsd: number | null }) {
  const toast = useToast();
  const q = useSpend();
  const [value, setValue] = useState(limitUsd === null ? "" : String(limitUsd));
  const [error, setError] = useState<string | null>(null);

  const parse = (): number | null | undefined => {
    const t = value.trim();
    if (t === "") return null;
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0 || n > 100000) return undefined;
    return Math.round(n * 100) / 100;
  };
  const parsed = parse();
  const dirty = value.trim() !== (limitUsd === null ? "" : String(limitUsd));

  return (
    <Card aria-labelledby="spend-h">
      <CardHeader id="spend-h" title="Monthly spending limit" />
      <div className="space-y-4 p-4">
        {q.data && <SpendMeter s={q.data} />}
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (parsed === undefined) {
              setError("Enter an amount from 0 to 100000, or leave empty for no limit.");
              return;
            }
            setError(null);
            const r = await repos.settings.update({ monthlyLimitUsd: parsed });
            r.ok
              ? toast.success(parsed === null ? "Spending limit removed." : "Spending limit saved.")
              : toast.error(r.message);
          }}
        >
          <Field
            label="Limit per month (US dollars)"
            htmlFor="set-limit"
            hint="Runs that would start, drafts that call AI, and posts to X stop once this is reached. Empty means no limit. Retry a stopped run after raising it."
            error={error}
          >
            <Input
              id="set-limit"
              inputMode="decimal"
              placeholder="No limit"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary" disabled={!dirty}>
            Save limit
          </Button>
        </form>
      </div>
    </Card>
  );
}
