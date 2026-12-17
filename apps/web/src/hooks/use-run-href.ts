"use client";

import { usePathname, useSearchParams } from "next/navigation";

/** Link to a run on the current page: the inspector opens as a drawer. */
export function useRunHref(): (runId: string) => string {
  const pathname = usePathname();
  const params = useSearchParams();
  return (runId) => {
    const next = new URLSearchParams(params.toString());
    next.set("run", runId);
    return `${pathname}?${next.toString()}`;
  };
}
