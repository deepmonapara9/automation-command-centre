import { z } from "zod";

export const AutomationEventType = z.enum([
  "automation.created",
  "automation.updated",
  "automation.activated",
  "automation.paused",
  "automation.resumed",
  "automation.archived",
  "run.queued",
  "run.started",
  "run.completed",
  "run.failed",
  "run.cancelled",
  "step.started",
  "step.completed",
  "step.failed",
  "step.skipped",
  "approval.requested",
  "approval.approved",
  "approval.rejected",
  "approval.expired",
  "draft.edited",
]);
export type AutomationEventType = z.infer<typeof AutomationEventType>;

export const AutomationEvent = z.object({
  id: z.string(),
  /** Global order, used as the live-update cursor. */
  position: z.string(),
  userId: z.string(),
  automationId: z.string(),
  automationName: z.string(),
  runId: z.string().nullable(),
  /** Order within the run, starting at 1. Null for automation.* events. */
  sequence: z.number().int().nullable(),
  type: AutomationEventType,
  /** ISO 8601, UTC. */
  occurredAt: z.string(),
  message: z.string(),
  payload: z.record(z.string(), z.unknown()),
});
export type AutomationEvent = z.infer<typeof AutomationEvent>;

export type EventCategory = "automation" | "run" | "step" | "approval" | "draft";

export function eventCategory(type: AutomationEventType): EventCategory {
  return type.split(".")[0] as EventCategory;
}
