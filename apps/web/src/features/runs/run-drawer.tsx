"use client";

import Link from "next/link";
import { Dialog } from "radix-ui";
import { Maximize2, X } from "lucide-react";
import { Button } from "@/components/ui";
import { RunInspector } from "./run-inspector";

/**
 * The run inspector opens as a drawer on desktop and fills the screen on a
 * phone. Its link is the current page plus ?run=<id>, and /runs/<id> opens it
 * as a full page.
 */
export function RunDrawer({ runId, onClose }: { runId: string | null; onClose: () => void }) {
  return (
    <Dialog.Root open={!!runId} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-overlay overlay-in" />
        <Dialog.Content className="drawer-in fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-line bg-bg md:w-[600px]">
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <Dialog.Title className="text-base font-semibold">Run inspector</Dialog.Title>
            <Dialog.Description className="sr-only">
              Status, steps, inputs, outputs and errors for one run
            </Dialog.Description>
            <div className="flex items-center gap-1">
              {runId && (
                <Link
                  href={`/runs/${runId}`}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted hover:bg-raised hover:text-fg"
                >
                  <Maximize2 aria-hidden className="size-3.5" /> Full page
                </Link>
              )}
              <Dialog.Close asChild>
                <Button variant="ghost" size="sm" aria-label="Close inspector">
                  <X aria-hidden className="size-4" />
                </Button>
              </Dialog.Close>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {runId && <RunInspector runId={runId} />}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
