"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { RunInspector } from "./run-inspector";

/** The run inspector as a full page, with its own link. */
export function RunPage({ id }: { id: string }) {
  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href="/executions"
        className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"
      >
        <ArrowLeft aria-hidden className="size-4" /> Executions
      </Link>
      <h1 className="mb-6 text-[28px] font-semibold leading-9 tracking-tight">Run inspector</h1>
      <RunInspector runId={id} />
    </div>
  );
}
