"use client";

import type { Approval, Run } from "@acc/contracts";
import { useQuery } from "@/hooks/use-query";
import { now } from "@/mocks/clock";

export type Attention = {
  loading: boolean;
  approvals: Approval[];
  failedRuns: Run[];
  count: number;
};

/** What needs a person: approvals waiting, and runs that failed in the last 7 days. */
export function useAttention(): Attention {
  const approvals = useQuery((r) => r.approvals.list(), []);
  const runs = useQuery((r) => r.runs.list({ status: "FAILED" }), []);
  const since = now().getTime() - 7 * 86_400_000;
  const pending = (approvals.data ?? []).filter((a) => a.status === "PENDING");
  const failed = (runs.data ?? []).filter((r) => new Date(r.createdAt).getTime() >= since);
  return {
    loading: approvals.loading || runs.loading,
    approvals: pending,
    failedRuns: failed,
    count: pending.length + failed.length,
  };
}
