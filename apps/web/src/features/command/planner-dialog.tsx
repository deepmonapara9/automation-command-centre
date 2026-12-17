"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import type { AutomationTemplate } from "@acc/contracts";
import { Button, DemoBadge, Modal } from "@/components/ui";
import { useQuery } from "@/hooks/use-query";
import { matchTemplate } from "./match-template";

/**
 * OVR-4. The command input accepts plain language. In release 1 there is no AI
 * planner: the words are matched to a template, and this is labelled as demo.
 */
export function PlannerDialog({
  instruction,
  onClose,
}: {
  instruction: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const templates = useQuery((r) => r.automations.templates(), []);
  const match = useMemo<AutomationTemplate | null>(
    () => (instruction && templates.data ? matchTemplate(instruction, templates.data) : null),
    [instruction, templates.data],
  );

  return (
    <Modal
      open={!!instruction}
      onOpenChange={(o) => !o && onClose()}
      title="Proposed plan"
      description="Review the plan before anything is created. Nothing runs until you activate it."
    >
      <div className="space-y-4 text-sm">
        <div className="rounded-lg border border-line bg-bg p-3">
          <p className="text-xs font-medium text-muted">Your instruction</p>
          <p className="mt-0.5 break-words">{instruction}</p>
        </div>
        <p className="flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/10 p-3 text-xs">
          <DemoBadge /> The AI planner arrives in release 4. For now your words are matched to the
          closest template.
        </p>
        {match ? (
          <div className="space-y-2">
            <p className="font-medium">{match.name}</p>
            <p className="text-muted">{match.description}</p>
            <ol className="list-decimal space-y-0.5 pl-5">
              {match.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="text-muted">
              Schedule: {match.defaultSchedule?.label ?? "Run on demand"} · Integrations:{" "}
              {match.integrations.join(", ") || "none"} · Approval:{" "}
              {match.approvalPoints.join(", ") || "none needed"}
            </p>
          </div>
        ) : (
          <p className="text-muted">Looking for a matching template…</p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!match}
            onClick={() => {
              if (!match) return;
              const id = match.id;
              onClose();
              router.push(`/automations/new?template=${id}`);
            }}
          >
            Review and create
          </Button>
        </div>
      </div>
    </Modal>
  );
}
